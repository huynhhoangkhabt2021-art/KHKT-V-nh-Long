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
  AdminHardwareConfig,
  AlertCategory,
  AlertStatus,
  AutoPurifierStatus,
  EnvironmentReading,
  FanMode,
  HardwareAlertState,
  MedicationDose,
  PurifierLevel,
} from '../types/health';
import { formatClockTime } from '../utils/healthLogic';
import {
  parseAdminHardwareConfigFromRtdb,
  parseHardwareAlertFromRtdb,
  parsePillBoxFromRtdb,
  parseSensorsFromRtdb,
  serializePillBoxToRtdb,
} from '../utils/firebaseRtdbMapper';
import { DEFAULT_DEVICE_ID } from '../utils/telemetryModeLogic';

/**
 * Subscribe to /sensors AND sibling /ir + /fan branches so hardware pushing
 * either nested (/sensors/ir, /sensors/fan) or root (/ir, /fan) seamlessly merges.
 */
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
  let latestSensors: unknown = null;
  let latestIr: unknown = null;
  let latestFan: unknown = null;

  const emit = () => {
    onUpdate(
      parseSensorsFromRtdb(latestSensors, Date.now(), {
        irRaw: latestIr,
        fanRaw: latestFan,
      })
    );
  };

  const unsubSensors = onValue(
    ref(rtdb, 'sensors'),
    (snapshot) => {
      latestSensors = snapshot.val();
      emit();
    },
    (error) => {
      onError?.(error);
    }
  );

  const unsubIr = onValue(
    ref(rtdb, 'ir'),
    (snapshot) => {
      latestIr = snapshot.val();
      if (latestSensors) emit();
    },
    () => {
      // Optional sibling branch
    }
  );

  const unsubFan = onValue(
    ref(rtdb, 'fan'),
    (snapshot) => {
      latestFan = snapshot.val();
      if (latestSensors) emit();
    },
    () => {
      // Optional sibling branch
    }
  );

  return () => {
    unsubSensors();
    unsubIr();
    unsubFan();
  };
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

export function subscribeRtdbDeviceConfig(
  onUpdate: (config: AdminHardwareConfig) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const configRef = ref(rtdb, `deviceConfig/${DEFAULT_DEVICE_ID}`);
  return onValue(
    configRef,
    (snapshot) => {
      onUpdate(parseAdminHardwareConfigFromRtdb(snapshot.val()));
    },
    (error) => {
      onError?.(error);
    }
  );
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
    device_id: payload.device_id || DEFAULT_DEVICE_ID,
    timestamp: now.toISOString(),
    source: 'web-admin-control',
    fanMode: payload.fanMode,
    requested_level: payload.fanLevel,
    fanLevel: payload.fanLevel,
    fanSpeed,
    updatedBy: payload.updatedBy || 'admin',
  });

  // Only update requested level & mode; driver_ready remains strictly controlled by ESP32 hardware
  await update(ref(rtdb, 'fan'), {
    mode: payload.fanMode,
    requested_level: payload.fanLevel,
  });
}

export async function writeAdminHardwareConfigToRtdb(
  config: AdminHardwareConfig,
  commandAction?: {
    type:
      | 'SYNC_CONFIG'
      | 'CHECK_SENSORS'
      | 'MOTOR_TEST'
      | 'CALIBRATE_SERVO'
      | 'CLEAR_ERRORS';
    motorLevel?: PurifierLevel;
    wifiPassword?: string;
  }
): Promise<void> {
  const now = new Date();
  // Never store plaintext Wi-Fi password in permanent public config node; send transient Wi-Fi update only via command if supplied
  const safeConfig = {
    deviceId: DEFAULT_DEVICE_ID,
    wifiSsid: config.wifiSsid,
    wifiGatewayNote: config.wifiGatewayNote || 'Đồng bộ qua Firebase RTDB',
    servoAngles: config.servoAngles,
    mq135BaselineAdc: config.mq135BaselineAdc,
    mq135AlertThresholdAdc: config.mq135AlertThresholdAdc,
    dhtTempOffset: config.dhtTempOffset,
    dhtHumidityOffset: config.dhtHumidityOffset,
    firmwareVersion: config.firmwareVersion,
    lastSensorCheckAt: config.lastSensorCheckAt || '',
    lastSensorCheckResult: config.lastSensorCheckResult || '',
    lastMotorTestLevel: config.lastMotorTestLevel ?? 0,
    lastMotorTestAt: config.lastMotorTestAt || '',
    errorLogs: config.errorLogs.slice(0, 30),
    updatedAt: now.toISOString(),
  };

  await set(ref(rtdb, `deviceConfig/${DEFAULT_DEVICE_ID}`), safeConfig);

  if (commandAction) {
    await set(ref(rtdb, `commands/device/${DEFAULT_DEVICE_ID}`), {
      action: commandAction.type,
      device_id: DEFAULT_DEVICE_ID,
      timestamp: now.toISOString(),
      servoAngles: config.servoAngles,
      mq135BaselineAdc: config.mq135BaselineAdc,
      mq135AlertThresholdAdc: config.mq135AlertThresholdAdc,
      dhtTempOffset: config.dhtTempOffset,
      dhtHumidityOffset: config.dhtHumidityOffset,
      wifiSsid: config.wifiSsid,
      ...(commandAction.wifiPassword ? { wifiPasswordUpdated: true } : {}),
      ...(commandAction.motorLevel !== undefined
        ? { testMotorLevel: commandAction.motorLevel }
        : {}),
    });
  }
}

export async function writePillBoxToRtdb(
  doses: MedicationDose[],
  deviceId = DEFAULT_DEVICE_ID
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
    device_id: payload.device_id || DEFAULT_DEVICE_ID,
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
    ...(status === 'resolved'
      ? { isAlert: false, resolvedAt: formatClockTime(now) }
      : {}),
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
  device_id: string;
  source: string;
  timestamp: string;
}): Promise<void> {
  await push(ref(rtdb, 'history/logs'), {
    ...entry,
    mode: 'REAL',
    createdAtIso: new Date().toISOString(),
  });
}
