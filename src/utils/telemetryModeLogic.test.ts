import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildActivityCsvReport,
  canPerformAdminAction,
  createInitialSimulationData,
  ESP32_OFFLINE_THRESHOLD_MS,
  evaluateEsp32ConnectionStatus,
  evaluateMq135AirQuality,
  filterActivityHistory,
  getDispenseStateMeta,
  getRoleDisplayLabel,
  parseTimestampToEpochMs,
  resolveEffectiveDispenseState,
} from './telemetryModeLogic.ts';
import { buildLocalDoctorReply, createSeedSmartHealthState } from './healthLogic.ts';
import type { MedicationDose } from '../types/health.ts';

test('evaluateEsp32ConnectionStatus handles SIMULATION, live REAL, stale OFFLINE, and explicit offline', () => {
  const sim = evaluateEsp32ConnectionStatus({
    mode: 'SIMULATION',
    hasLiveData: false,
    lastTimestamp: '09:00',
  });
  assert.equal(sim.online, true);
  assert.equal(sim.statusLabel, 'ONLINE');

  const now = 1_750_000_000_000;
  const freshReal = evaluateEsp32ConnectionStatus({
    mode: 'REAL',
    hasLiveData: true,
    receivedAtMs: now - 10_000,
    lastTimestamp: new Date(now - 10_000).toISOString(),
    nowMs: now,
  });
  assert.equal(freshReal.online, true);
  assert.equal(freshReal.statusLabel, 'ONLINE');

  const staleReal = evaluateEsp32ConnectionStatus({
    mode: 'REAL',
    hasLiveData: true,
    receivedAtMs: now - ESP32_OFFLINE_THRESHOLD_MS - 5000,
    lastTimestamp: new Date(now - ESP32_OFFLINE_THRESHOLD_MS - 5000).toISOString(),
    nowMs: now,
  });
  assert.equal(staleReal.online, false);
  assert.equal(staleReal.statusLabel, 'OFFLINE');

  const missingTimestampReal = evaluateEsp32ConnectionStatus({
    mode: 'REAL',
    hasLiveData: true,
    receivedAtMs: undefined,
    lastTimestamp: '08:15',
    nowMs: now,
  });
  assert.equal(missingTimestampReal.online, false);
  assert.equal(missingTimestampReal.lastUpdatedDisplay, '08:15');

  const explicitOffline = evaluateEsp32ConnectionStatus({
    mode: 'REAL',
    hasLiveData: true,
    receivedAtMs: now - 1000,
    explicitOnline: false,
    nowMs: now,
  });
  assert.equal(explicitOffline.online, false);
});

test('parseTimestampToEpochMs parses epoch seconds, ms, and ISO timestamps', () => {
  assert.equal(parseTimestampToEpochMs(1_750_000_000), 1_750_000_000_000);
  assert.equal(parseTimestampToEpochMs(1_750_000_000_000), 1_750_000_000_000);
  assert.ok(typeof parseTimestampToEpochMs('2026-11-24T12:00:00.000Z') === 'number');
  assert.equal(parseTimestampToEpochMs('not-a-timestamp'), null);
});

test('resolveEffectiveDispenseState & getDispenseStateMeta separate dispensed from confirmed_taken', () => {
  const baseDose: MedicationDose = {
    id: 'd1',
    trayNumber: 1,
    period: 'Sáng',
    time: '07:00',
    medicineName: 'Thuốc A',
    dosageNote: '1 viên',
    preMealNote: '',
    servoAngle: 0,
    dispenseState: 'dispensed',
    dispensedAt: '07:00',
    taken: false,
    alarmActive: true,
  };

  assert.equal(resolveEffectiveDispenseState(baseDose), 'dispensed');
  const dispensedMeta = getDispenseStateMeta(baseDose);
  assert.equal(dispensedMeta.label, 'Đã phát (Chờ uống)');

  const takenDose: MedicationDose = {
    ...baseDose,
    taken: true,
    takenAt: '07:04',
  };
  assert.equal(resolveEffectiveDispenseState(takenDose), 'confirmed_taken');
  assert.equal(getDispenseStateMeta(takenDose).label, 'Đã xác nhận uống');
});

test('evaluateMq135AirQuality evaluates MQ-135 ADC thresholds and fan levels 0..3', () => {
  assert.equal(evaluateMq135AirQuality(600, 35).recommendedLevel, 0);
  assert.equal(evaluateMq135AirQuality(1200, 72).recommendedLevel, 1);
  assert.equal(evaluateMq135AirQuality(1900, 125).recommendedLevel, 2);
  assert.equal(evaluateMq135AirQuality(2800, 180).recommendedLevel, 3);
});

test('canPerformAdminAction & getRoleDisplayLabel enforce Admin vs Caregiver RBAC', () => {
  assert.equal(canPerformAdminAction('admin'), true);
  assert.equal(canPerformAdminAction('caregiver'), false);
  assert.equal(canPerformAdminAction('relative'), false);
  assert.equal(canPerformAdminAction(null), false);
  assert.match(getRoleDisplayLabel('admin'), /Admin/);
  assert.match(getRoleDisplayLabel('caregiver'), /Caregiver/);
});

test('filterActivityHistory & buildActivityCsvReport filter strictly by mode and include UTF-8 BOM', () => {
  const sim = createInitialSimulationData(new Date('2026-11-24T12:00:00.000Z'));
  const mixed = [
    ...sim.activityHistory,
    {
      id: 'real-1',
      type: 'fan' as const,
      typeLabel: 'Tốc độ quạt',
      summary: 'Chuyển Mức 2',
      details: 'Lệnh phần cứng thật',
      severity: 'info' as const,
      timestamp: '12:05',
      dateKey: '2026-11-24',
      mode: 'REAL' as const,
      device_id: 'esp32-real-01',
      source: 'esp32-rtdb',
    },
  ];

  const onlyReal = filterActivityHistory(mixed, { mode: 'REAL' });
  assert.equal(onlyReal.length, 1);
  assert.equal(onlyReal[0].id, 'real-1');

  const onlyDispenseSim = filterActivityHistory(mixed, {
    mode: 'SIMULATION',
    type: 'dispense',
  });
  assert.equal(onlyDispenseSim.length, 1);

  const csv = buildActivityCsvReport(onlyReal);
  assert.ok(csv.startsWith('\uFEFF'));
  assert.match(csv, /Thoi_gian,Ngay,Che_do,Loai_su_kien/);
  assert.match(csv, /esp32-real-01/);
});

test('buildLocalDoctorReply warns clearly in SIMULATION mode and refuses self-diagnosis or dose changes', () => {
  const seed = createSeedSmartHealthState();
  const simReply = buildLocalDoctorReply(
    'Tôi có nên tự tăng liều thuốc huyết áp gấp đôi không?',
    seed.environment,
    seed.purifier,
    { dataMode: 'SIMULATION', isEsp32Online: true }
  );

  assert.match(simReply, /MÔ PHỎNG|SIMULATION/i);
  assert.match(simReply, /không tự ý|không được tự ý|thay đổi liều/i);

  const offlineReply = buildLocalDoctorReply(
    'Giải thích chỉ số cảm biến phòng hiện tại giúp tôi',
    seed.environment,
    seed.purifier,
    { dataMode: 'REAL', isEsp32Online: false }
  );
  assert.match(offlineReply, /OFFLINE/i);
});
