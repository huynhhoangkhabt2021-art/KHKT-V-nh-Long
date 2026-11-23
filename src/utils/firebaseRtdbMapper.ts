import type {
  AutoPurifierStatus,
  DayPeriod,
  EnvironmentReading,
  HardwareAlertState,
  MedicationDose,
  PurifierLevel,
} from '../types/health';
import {
  computeAutoPurifierState,
  formatClockTime,
  getTrayNumberForPeriod,
} from './healthLogic';

const PERIOD_KEY_MAP: Record<string, DayPeriod> = {
  sang: 'Sáng',
  'sáng': 'Sáng',
  tray1: 'Sáng',
  khay1: 'Sáng',
  'tray-1': 'Sáng',
  trua: 'Trưa',
  'trưa': 'Trưa',
  tray2: 'Trưa',
  khay2: 'Trưa',
  'tray-2': 'Trưa',
  chieu: 'Chiều',
  'chiều': 'Chiều',
  tray3: 'Chiều',
  khay3: 'Chiều',
  'tray-3': 'Chiều',
  toi: 'Tối',
  'tối': 'Tối',
  tray4: 'Tối',
  khay4: 'Tối',
  'tray-4': 'Tối',
};

const PERIOD_TO_RTDB_KEY: Record<DayPeriod, 'sang' | 'trua' | 'chieu' | 'toi'> = {
  Sáng: 'sang',
  Trưa: 'trua',
  Chiều: 'chieu',
  Tối: 'toi',
};

function toFiniteNumber(val: unknown, fallback = 0): number {
  const n = Number(val);
  return Number.isFinite(n) ? n : fallback;
}

export function formatFanSpeedDisplay(fanSpeed: number | string | undefined): string {
  if (fanSpeed === undefined || fanSpeed === null || fanSpeed === '') {
    return '0%';
  }
  if (typeof fanSpeed === 'number') {
    if (fanSpeed <= 3 && fanSpeed >= 0 && Number.isInteger(fanSpeed)) {
      if (fanSpeed === 0) return '0% (Nghỉ)';
      if (fanSpeed === 1) return 'Mức 1 (35%)';
      if (fanSpeed === 2) return 'Mức 2 (65%)';
      return 'Mức 3 (100%)';
    }
    return `${Math.max(0, Math.min(100, Math.round(fanSpeed)))}%`;
  }
  return String(fanSpeed).trim();
}

function derivePurifierFromFanSpeed(
  fanSpeed: unknown,
  aqi: number,
  temperature: number,
  humidity: number
): AutoPurifierStatus {
  if (fanSpeed === undefined || fanSpeed === null || fanSpeed === '') {
    return computeAutoPurifierState(aqi, temperature, humidity);
  }

  let level: PurifierLevel = 0;
  if (typeof fanSpeed === 'number') {
    if (fanSpeed <= 0) level = 0;
    else if (fanSpeed === 1 || (fanSpeed > 3 && fanSpeed <= 40)) level = 1;
    else if (fanSpeed === 2 || (fanSpeed > 40 && fanSpeed <= 75)) level = 2;
    else level = 3;
  } else {
    const clean = String(fanSpeed).toLowerCase().trim();
    const numericMatch = clean.match(/\d+/);
    if (
      clean === 'off' ||
      clean === 'nghỉ' ||
      clean === '0' ||
      clean === 'tắt'
    ) {
      level = 0;
    } else if (clean.includes('nhẹ') || clean === 'low') {
      level = 1;
    } else if (clean.includes('vừa') || clean.includes('trung') || clean === 'medium') {
      level = 2;
    } else if (clean.includes('mạnh') || clean.includes('tối đa') || clean === 'high' || clean === 'max') {
      level = 3;
    } else if (numericMatch) {
      const n = Number(numericMatch[0]);
      if (n <= 0) level = 0;
      else if (n === 1 || (n > 3 && n <= 40)) level = 1;
      else if (n === 2 || (n > 40 && n <= 75)) level = 2;
      else level = 3;
    }
  }

  const labelByLevel: Record<PurifierLevel, string> = {
    0: 'Đang nghỉ · Chế độ Tiết kiệm điện',
    1: 'Mức 1 · Công suất nhẹ (Tự động)',
    2: 'Mức 2 · Công suất trung bình (Tự động)',
    3: 'Mức 3 · Công suất tối đa (Tự động)',
  };

  return {
    on: level > 0,
    autoMode: true,
    level,
    levelLabel: labelByLevel[level],
    reason:
      level > 0
        ? `Quạt lọc khí từ nhánh sensors đang chạy ở tốc độ ${formatFanSpeedDisplay(
            typeof fanSpeed === 'number' || typeof fanSpeed === 'string'
              ? fanSpeed
              : 0
          )} (AQI: ${aqi}).`
        : `Không khí ổn định (${aqi} AQI, ${temperature.toFixed(1)}°C) — quạt lọc đang nghỉ tiết kiệm điện.`,
    powerSavingNote:
      level === 0
        ? 'Quạt đang ở trạng thái nghỉ tiết kiệm điện.'
        : `Tốc độ quạt hiện tại: ${formatFanSpeedDisplay(
            typeof fanSpeed === 'number' || typeof fanSpeed === 'string'
              ? fanSpeed
              : level
          )}.`,
  };
}

export function parseSensorsFromRtdb(raw: unknown): {
  environment: EnvironmentReading;
  purifier: AutoPurifierStatus;
  hasLiveData: boolean;
} {
  if (!raw || typeof raw !== 'object') {
    const emptyEnv: EnvironmentReading = {
      aqi: 0,
      pm25: 0,
      mq135Ppm: 0,
      temperature: 0,
      humidity: 0,
      fanSpeed: 0,
      source: 'firebase-rtdb',
      updatedAt: '--:--',
    };
    return {
      environment: emptyEnv,
      purifier: computeAutoPurifierState(0, 26, 55),
      hasLiveData: false,
    };
  }

  const obj = raw as Record<string, unknown>;
  const pm25 = Number(
    toFiniteNumber(obj.pm25 ?? obj.pm2_5 ?? obj.dust ?? 0, 0).toFixed(1)
  );
  const aqi = Math.max(
    0,
    Math.round(toFiniteNumber(obj.aqi ?? obj.mq135Aqi ?? 0, 0))
  );
  const mq135Ppm = Math.max(
    0,
    Math.round(
      toFiniteNumber(obj.mq135Ppm ?? obj.ppm ?? (aqi > 0 ? 110 + aqi * 2.1 : 0), 0)
    )
  );
  const temperature = Number(
    toFiniteNumber(obj.temperature ?? obj.temp ?? 0, 0).toFixed(1)
  );
  const humidity = Math.max(
    0,
    Math.min(100, Math.round(toFiniteNumber(obj.humidity ?? obj.hum ?? 0, 0)))
  );
  const rawFan = obj.fanSpeed ?? obj.fan_speed ?? obj.purifierSpeed;
  const fanSpeed: number | string =
    typeof rawFan === 'number' || typeof rawFan === 'string'
      ? rawFan
      : computeAutoPurifierState(aqi, temperature, humidity).level * 33;

  const updatedAt =
    typeof obj.updatedAt === 'string' && obj.updatedAt.trim()
      ? obj.updatedAt.trim()
      : formatClockTime(new Date());

  const environment: EnvironmentReading = {
    aqi,
    pm25,
    mq135Ppm,
    temperature,
    humidity,
    fanSpeed,
    source: 'firebase-rtdb',
    updatedAt,
  };

  const purifier = derivePurifierFromFanSpeed(rawFan, aqi, temperature, humidity);
  return { environment, purifier, hasLiveData: true };
}

function normalizeDoseEntry(
  raw: unknown,
  fallbackPeriod: DayPeriod,
  fallbackId: string
): MedicationDose | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;

  const periodStr = String(obj.period ?? obj.buoi ?? '').toLowerCase().trim();
  const mappedPeriod = PERIOD_KEY_MAP[periodStr] || fallbackPeriod;
  const trayNumber = getTrayNumberForPeriod(mappedPeriod);

  const daUongRaw =
    obj.daUong !== undefined
      ? obj.daUong
      : obj.taken !== undefined
        ? obj.taken
        : false;
  const taken = Boolean(daUongRaw);

  const timeVal = String(obj.time ?? obj.gio ?? '07:00').trim() || '07:00';
  const medName =
    String(obj.medicineName ?? obj.tenThuoc ?? '').trim() ||
    `Thuốc buổi ${mappedPeriod}`;
  const dosageNote =
    String(obj.dosageNote ?? obj.lieuLuong ?? '1 túi theo đơn').trim() ||
    '1 túi theo đơn';
  const preMealNote = String(obj.preMealNote ?? obj.luuY ?? '').trim();
  const servoAngle = Math.max(
    0,
    Math.min(
      180,
      toFiniteNumber(obj.servoAngle ?? obj.gocServo, (trayNumber - 1) * 45)
    )
  );
  const takenAt =
    typeof (obj.takenAt ?? obj.thoiGianDaUong) === 'string'
      ? String(obj.takenAt ?? obj.thoiGianDaUong)
      : undefined;
  const alarmActive = taken ? false : Boolean(obj.alarmActive ?? obj.canhBao);

  return {
    id: String(obj.id || fallbackId),
    trayNumber,
    period: mappedPeriod,
    time: timeVal,
    medicineName: medName,
    dosageNote,
    preMealNote,
    servoAngle,
    taken,
    ...(takenAt ? { takenAt } : {}),
    alarmActive,
    ...(typeof obj.irClearedAt === 'string'
      ? { irClearedAt: obj.irClearedAt }
      : {}),
  };
}

export function parsePillBoxFromRtdb(
  raw: unknown,
  emptyTemplate: MedicationDose[]
): { doses: MedicationDose[]; hasLiveData: boolean } {
  if (!raw) {
    return { doses: emptyTemplate, hasLiveData: false };
  }

  const parsed: MedicationDose[] = [];
  const seenIds = new Set<string>();

  const pushUnique = (dose: MedicationDose | null) => {
    if (!dose) return;
    if (seenIds.has(dose.id)) return;
    seenIds.add(dose.id);
    parsed.push(dose);
  };

  if (Array.isArray(raw)) {
    raw.forEach((item, idx) => {
      const periods: DayPeriod[] = ['Sáng', 'Trưa', 'Chiều', 'Tối'];
      const dose = normalizeDoseEntry(
        item,
        periods[idx % 4],
        `tray-${(idx % 4) + 1}-${idx}`
      );
      pushUnique(dose);
    });
  } else if (typeof raw === 'object') {
    const obj = raw as Record<string, unknown>;
    const orderedKeys: Array<{ key: string; period: DayPeriod; id: string }> = [
      { key: 'sang', period: 'Sáng', id: 'tray-1' },
      { key: 'trua', period: 'Trưa', id: 'tray-2' },
      { key: 'chieu', period: 'Chiều', id: 'tray-3' },
      { key: 'toi', period: 'Tối', id: 'tray-4' },
    ];

    // Read canonical Vietnamese keys sang/trua/chieu/toi first
    for (const entry of orderedKeys) {
      if (obj[entry.key] && typeof obj[entry.key] === 'object') {
        pushUnique(
          normalizeDoseEntry(obj[entry.key], entry.period, entry.id)
        );
      }
    }

    // Read any alternate keys (khay1..4, tray1..4, etc.)
    for (const [k, val] of Object.entries(obj)) {
      if (
        k === 'sang' ||
        k === 'trua' ||
        k === 'chieu' ||
        k === 'toi' ||
        k === 'extraSchedules' ||
        k === 'schedules' ||
        k === 'updatedAt'
      ) {
        continue;
      }
      const lower = k.toLowerCase();
      const mappedPeriod = PERIOD_KEY_MAP[lower] || 'Sáng';
      if (val && typeof val === 'object') {
        pushUnique(normalizeDoseEntry(val, mappedPeriod, k));
      }
    }

    // Read extraSchedules / schedules array or map
    const extras = obj.extraSchedules ?? obj.schedules;
    if (Array.isArray(extras)) {
      extras.forEach((item, idx) => {
        pushUnique(normalizeDoseEntry(item, 'Sáng', `extra-${idx}`));
      });
    } else if (extras && typeof extras === 'object') {
      for (const [k, val] of Object.entries(extras as Record<string, unknown>)) {
        pushUnique(normalizeDoseEntry(val, 'Sáng', k));
      }
    }
  }

  if (parsed.length === 0) {
    return { doses: emptyTemplate, hasLiveData: false };
  }

  return { doses: parsed, hasLiveData: true };
}

export function serializePillBoxToRtdb(
  doses: MedicationDose[]
): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    updatedAt: new Date().toISOString(),
  };
  const extraSchedules: Record<string, unknown>[] = [];
  const usedPeriods = new Set<DayPeriod>();

  const toRtdbEntry = (d: MedicationDose) => ({
    id: d.id,
    trayNumber: d.trayNumber,
    period: d.period,
    time: d.time,
    gio: d.time,
    medicineName: d.medicineName,
    tenThuoc: d.medicineName,
    dosageNote: d.dosageNote,
    lieuLuong: d.dosageNote,
    preMealNote: d.preMealNote,
    luuY: d.preMealNote,
    servoAngle: d.servoAngle,
    gocServo: d.servoAngle,
    daUong: Boolean(d.taken),
    taken: Boolean(d.taken),
    takenAt: d.takenAt ?? '',
    thoiGianDaUong: d.takenAt ?? '',
    alarmActive: Boolean(d.alarmActive),
    canhBao: Boolean(d.alarmActive),
    irClearedAt: d.irClearedAt ?? '',
  });

  for (const dose of doses) {
    const period = dose.period;
    const rtdbKey = PERIOD_TO_RTDB_KEY[period];
    if (!usedPeriods.has(period)) {
      usedPeriods.add(period);
      payload[rtdbKey] = toRtdbEntry(dose);
    } else {
      extraSchedules.push(toRtdbEntry(dose));
    }
  }

  if (extraSchedules.length > 0) {
    payload.extraSchedules = extraSchedules;
  }

  return payload;
}

export function parseHardwareAlertFromRtdb(raw: unknown): HardwareAlertState {
  if (!raw || typeof raw !== 'object') {
    return { isAlert: false, message: '' };
  }
  const obj = raw as Record<string, unknown>;
  const isAlert = Boolean(obj.isAlert);
  const message = String(obj.message ?? '').trim();
  const timestamp =
    typeof obj.timestamp === 'string' && obj.timestamp.trim()
      ? obj.timestamp.trim()
      : formatClockTime(new Date());
  const source =
    typeof obj.source === 'string' && obj.source.trim()
      ? obj.source.trim()
      : 'esp32-rtdb';

  return {
    isAlert,
    message,
    timestamp,
    source,
  };
}
