import {
  onValue,
  push,
  ref,
  set,
  update,
  type Unsubscribe,
} from 'firebase/database';
import { getFirebaseAnalytics, rtdb } from '../lib/firebase';
import type {
  AlertCategory,
  AlertStatus,
  AutoPurifierStatus,
  EnvironmentReading,
  FanMode,
  HardwareAlertState,
  MedicationDose,
  PurifierLevel,
} from '../types/health';
import { computeAutoPurifierState, formatClockTime } from '../utils/healthLogic';
import {
  parseHardwareAlertFromRtdb,
  parsePillBoxFromRtdb,
  parseSensorsFromRtdb,
  serializePillBoxToRtdb,
} from '../utils/firebaseRtdbMapper';

export function subscribeRtdbSensors(
  onUpdate: (data: {
    environment: EnvironmentReading;
    purifier: AutoPurifierStatus;
    hasLiveData: boolean;
    explicitOnline: boolean | null;
  }) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  void getFirebaseAnalytics();
  const sensorsRef = ref(rtdb, 'sensors');
  return onValue(
    sensorsRef,
    (snapshot) => {
      onUpdate(parseSensorsFromRtdb(snapshot.val()));
    },
    (error) => {
      onError?.(error);
    }
  );
}

export function subscribeRtdbPillBox(
  emptyTemplate: MedicationDose[],
  onUpdate: (data: { doses: MedicationDose[]; hasLiveData: boolean }) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const pillBoxRef = ref(rtdb, 'pillBox');
  return onValue(
    pillBoxRef,
    (snapshot) => {
      onUpdate(parsePillBoxFromRtdb(snapshot.val(), emptyTemplate));
    },
    (error) => {
      onError?.(error);
    }
  );
}

export function subscribeRtdbAlerts(
  onUpdate: (alert: HardwareAlertState) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const alertsRef = ref(rtdb, 'alerts');
  return onValue(
    alertsRef,
    (snapshot) => {
      onUpdate(parseHardwareAlertFromRtdb(snapshot.val()));
    },
    (error) => {
      onError?.(error);
    }
  );
}

export async function writeSensorsToRtdb(packet: {
  device_id?: string;
  aqi: number;
  mq135Adc?: number;
  mq135Ppm?: number;
  temperature: number;
  humidity: number;
  hasDustSensor?: boolean;
  pm25?: number;
  fanMode?: FanMode;
  fanLevel?: PurifierLevel;
  fanSpeed?: number | string;
  source?: string;
}): Promise<void> {
  const now = new Date();
  const auto = computeAutoPurifierState(
    packet.aqi,
    packet.temperature,
    packet.humidity
  );
  const fanLevel: PurifierLevel =
    packet.fanLevel !== undefined ? packet.fanLevel : auto.level;
  const fanSpeed =
    packet.fanSpeed !== undefined
      ? packet.fanSpeed
      : fanLevel === 0
        ? 0
        : fanLevel === 1
          ? 35
          : fanLevel === 2
            ? 65
            : 100;
  const mq135Adc =
    packet.mq135Adc !== undefined
      ? Math.round(packet.mq135Adc)
      : Math.min(4095, Math.round((packet.aqi / 220) * 3200 + 300));

  const payload: Record<string, unknown> = {
    device_id: packet.device_id || 'esp32-smart-health-01',
    timestamp: now.toISOString(),
    source: packet.source || 'web-firebase-sync',
    online: true,
    aqi: Math.round(packet.aqi),
    mq135Adc,
    mq135Ppm:
      packet.mq135Ppm !== undefined
        ? Math.round(packet.mq135Ppm)
        : Math.round(110 + packet.aqi * 2.1),
    hasDustSensor: Boolean(packet.hasDustSensor),
    temperature: Number(packet.temperature.toFixed(1)),
    humidity: Math.round(packet.humidity),
    fanMode: packet.fanMode || 'auto',
    fanLevel,
    fanSpeed,
    updatedAt: formatClockTime(now),
  };

  if (packet.hasDustSensor && typeof packet.pm25 === 'number') {
    payload.pm25 = Number(packet.pm25.toFixed(1));
  }

  await set(ref(rtdb, 'sensors'), payload);
}

export async function writeFanCommandToRtdb(payload: {
  device_id?: string;
  fanMode: FanMode;
  fanLevel: PurifierLevel;
  updatedBy?: string;
}): Promise<void> {
  const now = new Date();
  const fanSpeed =
    payload.fanLevel === 0
      ? 0
      : payload.fanLevel === 1
        ? 35
        : payload.fanLevel === 2
          ? 65
          : 100;

  await set(ref(rtdb, 'commands/fan'), {
    device_id: payload.device_id || 'esp32-smart-health-01',
    timestamp: now.toISOString(),
    source: 'web-admin-control',
    fanMode: payload.fanMode,
    fanLevel: payload.fanLevel,
    fanSpeed,
    updatedBy: payload.updatedBy || 'admin',
  });

  await update(ref(rtdb, 'sensors'), {
    fanMode: payload.fanMode,
    fanLevel: payload.fanLevel,
    fanSpeed,
  });
}

export async function writePillBoxToRtdb(
  doses: MedicationDose[],
  deviceId = 'web-portal'
): Promise<void> {
  await set(ref(rtdb, 'pillBox'), serializePillBoxToRtdb(doses, deviceId));
}

export async function writeHardwareAlertToRtdb(payload: {
  isAlert: boolean;
  message: string;
  category?: AlertCategory;
  severity?: 'info' | 'warning' | 'critical';
  status?: AlertStatus;
  device_id?: string;
  source?: string;
}): Promise<void> {
  const now = new Date();
  await set(ref(rtdb, 'alerts'), {
    isAlert: Boolean(payload.isAlert),
    message: payload.message.trim(),
    category: payload.category || 'manual_sos',
    severity: payload.severity || 'critical',
    status: payload.status || (payload.isAlert ? 'new' : 'resolved'),
    device_id: payload.device_id || 'esp32-smart-health-01',
    source: payload.source || 'web-sos',
    timestamp: formatClockTime(now),
    updatedAt: now.toISOString(),
  });
}

export async function updateHardwareAlertStatusOnRtdb(
  status: AlertStatus
): Promise<void> {
  const now = new Date();
  await update(ref(rtdb, 'alerts'), {
    status,
    ...(status === 'resolved' ? { isAlert: false, resolvedAt: formatClockTime(now) } : {}),
    updatedAt: now.toISOString(),
  });
}

export async function clearHardwareAlertOnRtdb(): Promise<void> {
  const now = new Date();
  await update(ref(rtdb, 'alerts'), {
    isAlert: false,
    message: '',
    status: 'resolved',
    resolvedAt: formatClockTime(now),
    updatedAt: now.toISOString(),
  });
}

export async function writeHistoryLogToRtdb(entry: {
  type: string;
  summary: string;
  details: string;
  mode: string;
  device_id: string;
  source: string;
  timestamp: string;
}): Promise<void> {
  await push(ref(rtdb, 'history/logs'), {
    ...entry,
    createdAtIso: new Date().toISOString(),
  });
}

