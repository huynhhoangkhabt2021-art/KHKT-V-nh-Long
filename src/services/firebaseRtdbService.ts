import {
  onValue,
  ref,
  set,
  update,
  type Unsubscribe,
} from 'firebase/database';
import { getFirebaseAnalytics, rtdb } from '../lib/firebase';
import type {
  AutoPurifierStatus,
  EnvironmentReading,
  HardwareAlertState,
  MedicationDose,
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
  pm25: number;
  aqi: number;
  temperature: number;
  humidity: number;
  fanSpeed?: number | string;
}): Promise<void> {
  const auto = computeAutoPurifierState(
    packet.aqi,
    packet.temperature,
    packet.humidity
  );
  const fanSpeed =
    packet.fanSpeed !== undefined
      ? packet.fanSpeed
      : auto.level === 0
        ? 0
        : auto.level === 1
          ? 35
          : auto.level === 2
            ? 65
            : 100;

  await set(ref(rtdb, 'sensors'), {
    pm25: Number(packet.pm25.toFixed(1)),
    aqi: Math.round(packet.aqi),
    mq135Ppm: Math.round(110 + packet.aqi * 2.1),
    temperature: Number(packet.temperature.toFixed(1)),
    humidity: Math.round(packet.humidity),
    fanSpeed,
    updatedAt: formatClockTime(new Date()),
  });
}

export async function writePillBoxToRtdb(
  doses: MedicationDose[]
): Promise<void> {
  await set(ref(rtdb, 'pillBox'), serializePillBoxToRtdb(doses));
}

export async function writeHardwareAlertToRtdb(payload: {
  isAlert: boolean;
  message: string;
  source?: string;
}): Promise<void> {
  await set(ref(rtdb, 'alerts'), {
    isAlert: Boolean(payload.isAlert),
    message: payload.message.trim(),
    source: payload.source || 'web-sos',
    timestamp: formatClockTime(new Date()),
    updatedAt: new Date().toISOString(),
  });
}

export async function clearHardwareAlertOnRtdb(): Promise<void> {
  await update(ref(rtdb, 'alerts'), {
    isAlert: false,
    message: '',
    resolvedAt: formatClockTime(new Date()),
    updatedAt: new Date().toISOString(),
  });
}
