import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applyIrDetectionToDoses,
  buildActivityCsvReport,
  canPerformAdminAction,
  canPerformCaregiverAction,
  DEFAULT_DEVICE_ID,
  ESP32_OFFLINE_THRESHOLD_MS,
  evaluateEsp32ConnectionStatus,
  evaluateMq135AirQuality,
  evaluateOverdueDoses,
  filterActivityHistory,
  getDispenseStateMeta,
  getRoleDisplayLabel,
  isSensorAnomaly,
  parseTimestampToEpochMs,
  resolveEffectiveDispenseState,
  resolveFanDriverStatus,
} from './telemetryModeLogic.ts';
import { buildLocalDoctorReply, createSeedSmartHealthState } from './healthLogic.ts';
import type { MedicationDose } from '../types/health.ts';

test('evaluateEsp32ConnectionStatus cleanly distinguishes WAITING, ONLINE, and OFFLINE', () => {
  const waiting = evaluateEsp32ConnectionStatus({
    hasLiveData: false,
  });
  assert.equal(waiting.online, false);
  assert.equal(waiting.status, 'WAITING');
  assert.equal(waiting.statusLabel, 'Đang chờ dữ liệu');
  assert.match(waiting.reason, new RegExp(DEFAULT_DEVICE_ID));

  const now = 1_750_000_000_000;
  const freshOnline = evaluateEsp32ConnectionStatus({
    hasLiveData: true,
    receivedAtMs: now - 10_000,
    lastTimestamp: new Date(now - 10_000).toISOString(),
    nowMs: now,
  });
  assert.equal(freshOnline.online, true);
  assert.equal(freshOnline.status, 'ONLINE');
  assert.equal(freshOnline.statusLabel, 'ONLINE');

  const staleOffline = evaluateEsp32ConnectionStatus({
    hasLiveData: true,
    receivedAtMs: now - ESP32_OFFLINE_THRESHOLD_MS - 5000,
    lastTimestamp: new Date(now - ESP32_OFFLINE_THRESHOLD_MS - 5000).toISOString(),
    nowMs: now,
  });
  assert.equal(staleOffline.online, false);
  assert.equal(staleOffline.status, 'OFFLINE');
  assert.equal(staleOffline.statusLabel, 'OFFLINE');

  const explicitOffline = evaluateEsp32ConnectionStatus({
    hasLiveData: true,
    receivedAtMs: now - 1000,
    explicitOnline: false,
    nowMs: now,
  });
  assert.equal(explicitOffline.online, false);
  assert.equal(explicitOffline.status, 'OFFLINE');
});

test('parseTimestampToEpochMs parses epoch seconds, ms, and ISO timestamps', () => {
  assert.equal(parseTimestampToEpochMs(1_750_000_000), 1_750_000_000_000);
  assert.equal(parseTimestampToEpochMs(1_750_000_000_000), 1_750_000_000_000);
  assert.ok(typeof parseTimestampToEpochMs('2026-11-24T12:00:00.000Z') === 'number');
  assert.equal(parseTimestampToEpochMs('not-a-timestamp'), null);
});

test('applyIrDetectionToDoses moves tray to DISPENSED only — NEVER USER_CONFIRMED or taken=true', () => {
  const seedDoses = createSeedSmartHealthState().doses;
  const afterIr = applyIrDetectionToDoses(
    seedDoses,
    {
      tray1_detected: true,
      tray2_detected: false,
      tray3_detected: false,
      tray4_detected: false,
    },
    '07:03'
  );

  assert.equal(afterIr[0].dispenseState, 'DISPENSED');
  assert.equal(afterIr[0].taken, false);
  assert.notEqual(afterIr[0].dispenseState, 'USER_CONFIRMED');
  assert.equal(afterIr[0].irClearedAt, '07:03');
  assert.equal(afterIr[1].dispenseState, 'WAITING');
});

test('resolveEffectiveDispenseState & getDispenseStateMeta support all 7 states cleanly', () => {
  const baseDose: MedicationDose = {
    id: 'd1',
    trayNumber: 1,
    period: 'Sáng',
    time: '07:00',
    medicineName: 'Thuốc A',
    dosageNote: '1 viên',
    preMealNote: '',
    servoAngle: 0,
    dispenseState: 'DISPENSED',
    dispensedAt: '07:00',
    taken: false,
    alarmActive: true,
  };

  assert.equal(resolveEffectiveDispenseState(baseDose), 'DISPENSED');
  assert.equal(getDispenseStateMeta(baseDose).label, 'Đã phát (Chờ xác nhận)');

  const failedDose: MedicationDose = { ...baseDose, dispenseState: 'DISPENSE_FAILED', alarmActive: false };
  assert.equal(getDispenseStateMeta(failedDose).label, 'Phát thuốc thất bại');

  const missedDose: MedicationDose = { ...baseDose, dispenseState: 'MISSED', alarmActive: false };
  assert.equal(getDispenseStateMeta(missedDose).label, 'Đã quá giờ (Bỏ lỡ)');

  const confirmedDose: MedicationDose = {
    ...baseDose,
    dispenseState: 'USER_CONFIRMED',
    taken: true,
    takenAt: '07:04',
  };
  assert.equal(resolveEffectiveDispenseState(confirmedDose), 'USER_CONFIRMED');
  assert.equal(getDispenseStateMeta(confirmedDose).label, 'Đã xác nhận uống');
});

test('evaluateOverdueDoses marks unconfirmed past schedules as MISSED after graceMinutes', () => {
  const doses: MedicationDose[] = [
    {
      id: 'd-old',
      trayNumber: 1,
      period: 'Sáng',
      time: '07:00',
      medicineName: 'Thuốc Sáng',
      dosageNote: '1 viên',
      preMealNote: '',
      servoAngle: 0,
      dispenseState: 'DISPENSED',
      taken: false,
    },
    {
      id: 'd-done',
      trayNumber: 2,
      period: 'Trưa',
      time: '07:00',
      medicineName: 'Thuốc Đã Uống',
      dosageNote: '1 viên',
      preMealNote: '',
      servoAngle: 45,
      dispenseState: 'USER_CONFIRMED',
      taken: true,
    },
  ];
  const nineAm = new Date(2026, 10, 27, 9, 0);
  const checked = evaluateOverdueDoses(doses, nineAm, 60);
  assert.equal(checked[0].dispenseState, 'MISSED');
  assert.equal(checked[1].dispenseState, 'USER_CONFIRMED');
});

test('resolveFanDriverStatus hides active fan level unless driverReady === true', () => {
  const unconfirmed = resolveFanDriverStatus({
    mode: 'auto',
    requestedLevel: 2,
    driverReady: false,
    actualLevel: null,
  });
  assert.equal(unconfirmed.confirmed, false);
  assert.equal(unconfirmed.activeLevel, null);
  assert.equal(unconfirmed.activeLabel, 'Chưa xác nhận');
  assert.match(unconfirmed.statusMessage, /chờ xác nhận driver/i);

  const confirmed = resolveFanDriverStatus({
    mode: 'manual',
    requestedLevel: 3,
    driverReady: true,
    actualLevel: 3,
  });
  assert.equal(confirmed.confirmed, true);
  assert.equal(confirmed.activeLevel, 3);
  assert.equal(confirmed.activeLabel, 'Cao');
});

test('evaluateMq135AirQuality evaluates MQ-135 ADC thresholds and fan levels 0..3', () => {
  assert.equal(evaluateMq135AirQuality(600, 35).recommendedLevel, 0);
  assert.equal(evaluateMq135AirQuality(1200, 72).recommendedLevel, 1);
  assert.equal(evaluateMq135AirQuality(1900, 125).recommendedLevel, 2);
  assert.equal(evaluateMq135AirQuality(2800, 180).recommendedLevel, 3);
});

test('canPerformAdminAction & canPerformCaregiverAction enforce Admin vs Caregiver RBAC', () => {
  assert.equal(canPerformAdminAction('admin'), true);
  assert.equal(canPerformAdminAction('caregiver'), false);
  assert.equal(canPerformCaregiverAction('admin'), true);
  assert.equal(canPerformCaregiverAction('caregiver'), true);
  assert.equal(canPerformCaregiverAction(null), false);
  assert.match(getRoleDisplayLabel('admin'), /Admin/);
});

test('isSensorAnomaly detects extreme temperature, humidity, MQ-135 ADC, or sensor errors', () => {
  const seed = createSeedSmartHealthState().environment;
  assert.equal(
    isSensorAnomaly({ ...seed, temperature: 26, humidity: 58, mq135Adc: 700 }).abnormal,
    false
  );
  assert.equal(
    isSensorAnomaly({ ...seed, temperature: 48, humidity: 58, mq135Adc: 700 }).abnormal,
    true
  );
  assert.equal(
    isSensorAnomaly({ ...seed, temperature: 26, humidity: 58, mq135Adc: 2800 }).abnormal,
    true
  );
});

test('filterActivityHistory & buildActivityCsvReport build clean UTF-8 BOM CSV', () => {
  const mixed = [
    {
      id: 'real-1',
      type: 'fan' as const,
      typeLabel: 'Tốc độ quạt',
      summary: 'Chuyển Mức Trung bình',
      details: 'Lệnh phần cứng thật',
      severity: 'info' as const,
      timestamp: '12:05',
      dateKey: '2026-11-24',
      mode: 'REAL' as const,
      device_id: DEFAULT_DEVICE_ID,
      source: 'esp32-rtdb',
    },
    {
      id: 'real-2',
      type: 'dispense' as const,
      typeLabel: 'Phát thuốc',
      summary: 'Khay 1 Sáng',
      details: 'Đã phát',
      severity: 'info' as const,
      timestamp: '07:05',
      dateKey: '2026-11-25',
      mode: 'REAL' as const,
      device_id: DEFAULT_DEVICE_ID,
      source: 'esp32-rtdb',
    },
  ];

  const onlyFan = filterActivityHistory(mixed, { type: 'fan' });
  assert.equal(onlyFan.length, 1);
  assert.equal(onlyFan[0].id, 'real-1');

  const csv = buildActivityCsvReport(onlyFan);
  assert.ok(csv.startsWith('\uFEFF'));
  assert.match(csv, /Thoi_gian,Ngay,Loai_su_kien/);
  assert.match(csv, new RegExp(DEFAULT_DEVICE_ID));
});

test('buildLocalDoctorReply uses Trợ lý sức khỏe framing, notes waiting/offline, and refuses dose edits', () => {
  const seed = createSeedSmartHealthState();
  const doseRefusal = buildLocalDoctorReply(
    'Tôi có nên tự tăng liều thuốc huyết áp gấp đôi không?',
    seed.environment,
    seed.purifier,
    { hasLiveData: false, isEsp32Online: false }
  );

  assert.match(doseRefusal, /Trợ lý sức khỏe/);
  assert.match(doseRefusal, /KHÔNG chẩn đoán|thay đổi liều/i);

  const offlineReply = buildLocalDoctorReply(
    'Giải thích chỉ số cảm biến phòng hiện tại giúp tôi',
    seed.environment,
    seed.purifier,
    { hasLiveData: true, isEsp32Online: false }
  );
  assert.match(offlineReply, /OFFLINE/i);
});
