import 'dotenv/config';
import express from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import type {
  AuthUser,
  CustomMedicalDoc,
  DataMode,
  EmergencyMedicalCard,
  Esp32PendingCommand,
  FamilyHealthAlert,
  FeelingMood,
  MedicalRecordProfile,
  MedicationDose,
  SmartHealthState,
  SosContact,
  UserRole,
} from './src/types/health.ts';
import {
  buildHealthAlertSmsBody,
  buildLocalDoctorReply,
  computeAutoPurifierState,
  createDefaultAdminHardwareConfig,
  createDefaultGeneralSettings,
  createEmptyMedicalRecord,
  createSeedSmartHealthState,
  formatClockTime,
  getTrayNumberForPeriod,
  normalizeDocCategoryLabel,
} from './src/utils/healthLogic.ts';

const PORT = Number(process.env.PORT) || 3000;
const DATA_DIR = process.env.DATA_DIR
  ? path.resolve(process.env.DATA_DIR)
  : path.resolve(process.cwd(), '.data');
const DATA_FILE = path.join(DATA_DIR, 'smart-healthcare-state.json');

interface StoredAccount {
  id: string;
  fullName: string;
  username: string;
  phone: string;
  role: UserRole;
  salt: string;
  passwordHash: string;
  pinSalt?: string;
  pinHash?: string;
  createdAt: string;
}

interface InternalPersistedData {
  publicState: SmartHealthState;
  accounts: StoredAccount[];
}

function hashSecret(secret: string, salt?: string): { salt: string; hash: string } {
  const actualSalt = salt || crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(secret, actualSalt, 32).toString('hex');
  return { salt: actualSalt, hash: derived };
}

function verifySecret(secret: string, salt: string, expectedHash: string): boolean {
  try {
    const derived = crypto.scryptSync(secret, salt, 32);
    const expectedBuf = Buffer.from(expectedHash, 'hex');
    if (derived.length !== expectedBuf.length) return false;
    return crypto.timingSafeEqual(derived, expectedBuf);
  } catch {
    return false;
  }
}

function createInitialPersistedData(): InternalPersistedData {
  const demoPass = hashSecret('1234');
  const demoPin = hashSecret('1234');

  return {
    publicState: createSeedSmartHealthState(),
    accounts: [
      {
        id: 'acc-demo-1',
        fullName: 'Gia Đình Chăm Sóc',
        username: 'giadinh',
        phone: '0912345678',
        role: 'caregiver',
        salt: demoPass.salt,
        passwordHash: demoPass.hash,
        pinSalt: demoPin.salt,
        pinHash: demoPin.hash,
        createdAt: new Date().toISOString(),
      },
    ],
  };
}

function loadPersistedData(): InternalPersistedData {
  try {
    if (fs.existsSync(DATA_FILE)) {
      const raw = fs.readFileSync(DATA_FILE, 'utf-8');
      const parsed = JSON.parse(raw) as InternalPersistedData;
      if (
        parsed &&
        parsed.publicState &&
        parsed.publicState.environment &&
        Array.isArray(parsed.publicState.doses) &&
        Array.isArray(parsed.accounts)
      ) {
        if (!parsed.publicState.emergencyCard) {
          parsed.publicState.emergencyCard = {
            fullName: '',
            bloodType: '',
            conditions: '',
            allergies: '',
          };
        }
        if (!parsed.publicState.medicalRecord) {
          parsed.publicState.medicalRecord = createEmptyMedicalRecord();
        }
        if (!Array.isArray(parsed.publicState.customDocs)) {
          parsed.publicState.customDocs = [];
        }
        if (!Array.isArray(parsed.publicState.familyAlerts)) {
          parsed.publicState.familyAlerts = [];
        }
        if (!parsed.publicState.generalSettings) {
          parsed.publicState.generalSettings = createDefaultGeneralSettings();
        }
        if (!parsed.publicState.adminHardwareConfig) {
          parsed.publicState.adminHardwareConfig = createDefaultAdminHardwareConfig();
        }
        parsed.publicState.doses = parsed.publicState.doses.map((d) => {
          const rawState = String(d.dispenseState || '');
          return {
            ...d,
            preMealNote: d.preMealNote ?? '',
            dispenseState: d.taken
              ? 'USER_CONFIRMED'
              : rawState === 'confirmed_taken'
                ? 'USER_CONFIRMED'
                : rawState === 'failed'
                  ? 'DISPENSE_FAILED'
                  : rawState === 'dispensed'
                    ? 'DISPENSED'
                    : rawState === 'dispensing'
                      ? 'DISPENSING'
                      : rawState === 'due'
                        ? 'MEDICINE_DUE'
                        : d.dispenseState || 'WAITING',
            alarmActive: Boolean(d.alarmActive),
          };
        });
        return parsed;
      }
    }
  } catch (err) {
    console.warn('Could not read persisted state, resetting seed:', err);
  }
  const initial = createInitialPersistedData();
  savePersistedData(initial);
  return initial;
}

function savePersistedData(data: InternalPersistedData): void {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2), 'utf-8');
  } catch (err) {
    console.warn('Could not persist state:', err);
  }
}

let db: InternalPersistedData = loadPersistedData();

// Ephemeral in-memory session tokens (cleared on server restart or logout)
const sessionTokens = new Map<string, string>(); // token -> userId

function toPublicState(): SmartHealthState {
  return { ...db.publicState };
}

function toAuthUser(account: StoredAccount): AuthUser {
  return {
    id: account.id,
    fullName: account.fullName,
    username: account.username,
    phone: account.phone,
    role: account.role,
    createdAt: account.createdAt,
  };
}

function getAuthenticatedUser(req: express.Request): AuthUser | null {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (!token) return null;
  const userId = sessionTokens.get(token);
  if (!userId) return null;
  const account = db.accounts.find((a) => a.id === userId);
  return account ? toAuthUser(account) : null;
}

function buildFallbackDoctorReply(
  question: string,
  options?: { dataMode?: DataMode; hasLiveData?: boolean; isEsp32Online?: boolean }
): string {
  return buildLocalDoctorReply(
    question,
    db.publicState.environment,
    db.publicState.purifier,
    options
  );
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  app.use('/api', (req, res, next) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,DELETE,OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type,Authorization');
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.get('/api/auth/admin-status', (_req, res) => {
    res.json({
      hasAdmin: db.accounts.some((a) => a.role === 'admin'),
      passcodeConfigured: Boolean((process.env.ADMIN_PASSCODE || '').trim()),
    });
  });

  // ---- Auth Endpoints ----
  app.post('/api/auth/register', (req, res) => {
    const body = req.body ?? {};
    const fullName = String(body.fullName || '').trim();
    const username = String(body.username || '').trim().toLowerCase();
    const phone = String(body.phone || '').trim();
    const password = String(body.password || '');
    const pin = String(body.pin || '').trim();
    const requestedRole = String(body.role || 'caregiver').trim() as UserRole;
    const allowedRoles: UserRole[] = [
      'admin',
      'caregiver',
      'elderly',
      'relative',
      'doctor',
    ];
    const role: UserRole = allowedRoles.includes(requestedRole)
      ? requestedRole
      : 'caregiver';

    if (!fullName || (!phone && !username) || password.length < 4) {
      res.status(400).json({
        error: 'Vui lòng nhập đầy đủ họ tên, số điện thoại và mật khẩu tối thiểu 4 ký tự.',
      });
      return;
    }

    if (pin && !/^\d{4}$/.test(pin)) {
      res.status(400).json({
        error: 'Mã PIN đăng nhập phải gồm đúng 4 chữ số (0-9).',
      });
      return;
    }

    if (role === 'admin') {
      const configuredPasscode = (process.env.ADMIN_PASSCODE || '').trim();
      const providedPasscode = String(body.adminPasscode || '').trim();
      const adminExists = db.accounts.some((a) => a.role === 'admin');
      const caller = getAuthenticatedUser(req);

      if (configuredPasscode) {
        if (providedPasscode !== configuredPasscode) {
          res.status(403).json({
            error:
              'Mã xác thực Quản trị viên (ADMIN_PASSCODE) chưa đúng. Không thể tạo tài khoản Admin.',
          });
          return;
        }
      } else if (adminExists && caller?.role !== 'admin') {
        res.status(403).json({
          error:
            'Hệ thống đã có tài khoản Quản trị viên. Vui lòng đăng nhập bằng tài khoản Admin hoặc chọn vai trò Người chăm sóc (Caregiver).',
        });
        return;
      }
    }

    const actualUsername = username || phone;
    const duplicate = db.accounts.find(
      (a) =>
        a.username.toLowerCase() === actualUsername ||
        (phone && a.phone === phone)
    );
    if (duplicate) {
      res.status(409).json({
        error: 'Số điện thoại hoặc tài khoản này đã được đăng ký.',
      });
      return;
    }

    const { salt, hash } = hashSecret(password);
    const pinSecret = pin ? hashSecret(pin) : null;
    const newAccount: StoredAccount = {
      id: `acc-${Date.now()}`,
      fullName,
      username: actualUsername,
      phone,
      role,
      salt,
      passwordHash: hash,
      ...(pinSecret ? { pinSalt: pinSecret.salt, pinHash: pinSecret.hash } : {}),
      createdAt: new Date().toISOString(),
    };
    db.accounts.push(newAccount);

    if (body.sosPhone && String(body.sosPhone).trim()) {
      const sosContact: SosContact = {
        id: `sos-${Date.now()}`,
        name: String(body.sosName || 'Người thân khẩn cấp').trim(),
        relationship: String(body.sosRelationship || 'Người thân').trim(),
        phone: String(body.sosPhone).trim(),
        priority: 1,
      };
      db.publicState.sosContacts = [
        sosContact,
        ...db.publicState.sosContacts.filter((c) => c.phone !== sosContact.phone),
      ];
    }

    db.publicState.setupCompleted = true;
    savePersistedData(db);

    const token = crypto.randomBytes(24).toString('hex');
    sessionTokens.set(token, newAccount.id);

    res.json({
      ok: true,
      token,
      user: toAuthUser(newAccount),
      state: toPublicState(),
    });
  });

  app.post('/api/auth/login', (req, res) => {
    const body = req.body ?? {};
    const identifier = String(body.identifier || body.phone || '').trim().toLowerCase();
    const password = String(body.password || '');
    const pin = String(body.pin || '').trim();

    if (!password && !pin) {
      res.status(400).json({
        error: 'Vui lòng nhập mật khẩu hoặc mã PIN 4 số để đăng nhập.',
      });
      return;
    }

    let account: StoredAccount | undefined;

    if (identifier) {
      account = db.accounts.find(
        (a) =>
          a.username.toLowerCase() === identifier ||
          (a.phone && a.phone === identifier)
      );
      if (!account) {
        res.status(401).json({
          error: 'Số điện thoại hoặc tài khoản chưa được đăng ký.',
        });
        return;
      }
      const passOk = password
        ? verifySecret(password, account.salt, account.passwordHash)
        : false;
      const pinOk =
        pin && account.pinSalt && account.pinHash
          ? verifySecret(pin, account.pinSalt, account.pinHash)
          : false;
      if (!passOk && !pinOk) {
        res.status(401).json({
          error: 'Mật khẩu hoặc mã PIN 4 số chưa đúng.',
        });
        return;
      }
    } else if (/^\d{4}$/.test(pin)) {
      const matchedAccounts = db.accounts.filter(
        (a) => a.pinSalt && a.pinHash && verifySecret(pin, a.pinSalt, a.pinHash)
      );
      if (matchedAccounts.length === 1) {
        account = matchedAccounts[0];
      } else if (matchedAccounts.length > 1) {
        res.status(400).json({
          error: 'Có nhiều tài khoản dùng cùng mã PIN này. Vui lòng nhập thêm Số điện thoại.',
        });
        return;
      } else {
        res.status(401).json({
          error: 'Mã PIN 4 số chưa đúng.',
        });
        return;
      }
    } else {
      res.status(400).json({
        error: 'Vui lòng nhập Số điện thoại hoặc mã PIN 4 số hợp lệ.',
      });
      return;
    }

    const token = crypto.randomBytes(24).toString('hex');
    sessionTokens.set(token, account.id);

    res.json({
      ok: true,
      token,
      user: toAuthUser(account),
      state: toPublicState(),
    });
  });

  app.get('/api/auth/me', (req, res) => {
    const user = getAuthenticatedUser(req);
    if (!user) {
      res.status(401).json({ error: 'Phiên đăng nhập hết hạn hoặc chưa đăng nhập.' });
      return;
    }
    res.json({ ok: true, user, state: toPublicState() });
  });

  app.post('/api/auth/logout', (req, res) => {
    const header = req.headers.authorization || '';
    const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
    if (token) sessionTokens.delete(token);
    res.json({ ok: true });
  });

  // ---- State & Setup Endpoints ----
  app.get('/api/state', (_req, res) => {
    res.json(toPublicState());
  });

  app.put('/api/settings', (req, res) => {
    const body = req.body ?? {};
    if (Array.isArray(body.sosContacts)) {
      db.publicState.sosContacts = (body.sosContacts as SosContact[])
        .map((c, idx) => ({
          id: c.id || `sos-${Date.now()}-${idx}`,
          ...(c.slot ? { slot: c.slot } : {}),
          name: String(c.name || '').trim(),
          relationship: String(c.relationship || 'Người thân').trim(),
          phone: String(c.phone || '').trim(),
          priority: Number(c.priority) || idx + 1,
        }))
        .filter((c) => c.name && c.phone);
    }

    if (body.emergencyCard && typeof body.emergencyCard === 'object') {
      const card = body.emergencyCard as Partial<EmergencyMedicalCard>;
      db.publicState.emergencyCard = {
        fullName: String(card.fullName ?? '').trim(),
        bloodType: String(card.bloodType ?? '').trim(),
        conditions: String(card.conditions ?? '').trim(),
        allergies: String(card.allergies ?? '').trim(),
      };
    }

    if (body.medicalRecord && typeof body.medicalRecord === 'object') {
      const rec = body.medicalRecord as Partial<MedicalRecordProfile>;
      db.publicState.medicalRecord = {
        ...createEmptyMedicalRecord(),
        ...db.publicState.medicalRecord,
        ...rec,
      };
    }

    if (Array.isArray(body.doses)) {
      db.publicState.doses = (body.doses as MedicationDose[])
        .slice(0, 24)
        .map((d, idx) => {
          const period = (['Sáng', 'Trưa', 'Chiều', 'Tối'].includes(d.period)
            ? d.period
            : 'Sáng') as MedicationDose['period'];
          return {
            ...d,
            id: d.id || `tray-${Date.now()}-${idx}`,
            period,
            trayNumber: getTrayNumberForPeriod(period),
            quantity: String(d.quantity ?? '1 viên').trim() || '1 viên',
            preMealNote: String(d.preMealNote ?? '').trim(),
            dosageNote: String(d.dosageNote ?? '').trim(),
            medicineName: String(d.medicineName ?? '').trim() || 'Túm thuốc cần uống',
            time: String(d.time || '07:00').trim(),
            servoAngle: Math.max(0, Math.min(180, Number(d.servoAngle) || 0)),
            dispenseState: d.taken
              ? 'USER_CONFIRMED'
              : d.dispenseState || 'WAITING',
            taken: Boolean(d.taken),
            alarmActive: Boolean(d.alarmActive),
          };
        });
    }

    if (body.generalSettings && typeof body.generalSettings === 'object') {
      const gs = body.generalSettings as Partial<
        NonNullable<SmartHealthState['generalSettings']>
      >;
      db.publicState.generalSettings = {
        volume: Math.max(0, Math.min(100, Number(gs.volume ?? 85))),
        soundAlertsEnabled: gs.soundAlertsEnabled !== false,
        browserNotificationsEnabled: Boolean(gs.browserNotificationsEnabled),
      };
    }

    if (body.adminHardwareConfig && typeof body.adminHardwareConfig === 'object') {
      const caller = getAuthenticatedUser(req);
      if (!caller || caller.role !== 'admin') {
        res.status(403).json({
          error: 'Chỉ Quản trị viên (Admin) mới được phép thay đổi cấu hình phần cứng nâng cao.',
        });
        return;
      }
      const prev =
        db.publicState.adminHardwareConfig || createDefaultAdminHardwareConfig();
      const cfg = body.adminHardwareConfig as Partial<
        NonNullable<SmartHealthState['adminHardwareConfig']>
      >;
      db.publicState.adminHardwareConfig = {
        ...prev,
        ...cfg,
        deviceId: 'SMART_HEALTHCARE_01',
        errorLogs: Array.isArray(cfg.errorLogs)
          ? cfg.errorLogs.slice(0, 30)
          : prev.errorLogs,
      };
    }

    if (typeof body.setupCompleted === 'boolean') {
      db.publicState.setupCompleted = body.setupCompleted;
    }

    savePersistedData(db);
    res.json({ ok: true, state: toPublicState() });
  });



  // ---- Real ESP32 MQ-135 & DHT22 Telemetry + Servo Command Queue ----
  app.post('/api/esp32/telemetry', (req, res) => {
    const body = req.body ?? {};
    const nowTime = formatClockTime(new Date());

    const rawAqi = body.mq135Aqi ?? body.aqi;
    const rawPpm = body.mq135Ppm ?? body.ppm;
    const rawTemp = body.temperature ?? body.temp;
    const rawHum = body.humidity ?? body.hum;

    const parsedAqi = Number(rawAqi);
    const parsedPpm = Number(rawPpm);
    const parsedTemp = Number(rawTemp);
    const parsedHum = Number(rawHum);

    if (!Number.isNaN(parsedAqi) && parsedAqi >= 0 && parsedAqi <= 500) {
      db.publicState.environment.aqi = Math.round(parsedAqi);
    }
    if (!Number.isNaN(parsedPpm) && parsedPpm >= 0 && parsedPpm <= 5000) {
      db.publicState.environment.mq135Ppm = Math.round(parsedPpm);
    } else if (!Number.isNaN(parsedAqi)) {
      db.publicState.environment.mq135Ppm = Math.round(110 + parsedAqi * 2.1);
    }

    if (!Number.isNaN(parsedTemp) && parsedTemp >= -10 && parsedTemp <= 60) {
      db.publicState.environment.temperature = Number(parsedTemp.toFixed(1));
    }
    if (!Number.isNaN(parsedHum) && parsedHum >= 0 && parsedHum <= 100) {
      db.publicState.environment.humidity = Math.round(parsedHum);
    }

    db.publicState.environment.source =
      body.source === 'esp32-serial' ? 'esp32-serial' : 'esp32-http';
    db.publicState.environment.updatedAt = nowTime;
    db.publicState.esp32LastSeen = new Date().toISOString();

    // Air Purifier operates automatically based on MQ-135 & DHT22 readings
    db.publicState.purifier = computeAutoPurifierState(
      db.publicState.environment.aqi,
      db.publicState.environment.temperature,
      db.publicState.environment.humidity
    );

    savePersistedData(db);
    res.json({
      ok: true,
      purifierOn: db.publicState.purifier.on,
      purifierLevel: db.publicState.purifier.level,
      commands: db.publicState.pendingEsp32Commands,
      state: toPublicState(),
    });
  });

  app.get('/api/esp32/commands', (_req, res) => {
    res.json({
      ok: true,
      purifierOn: db.publicState.purifier.on,
      purifierLevel: db.publicState.purifier.level,
      commands: db.publicState.pendingEsp32Commands,
    });
  });

  app.post('/api/esp32/commands/ack', (req, res) => {
    const body = req.body ?? {};
    if (body.all) {
      db.publicState.pendingEsp32Commands = [];
    } else if (body.commandId) {
      db.publicState.pendingEsp32Commands =
        db.publicState.pendingEsp32Commands.filter((c) => c.id !== body.commandId);
    }
    savePersistedData(db);
    res.json({
      ok: true,
      commands: db.publicState.pendingEsp32Commands,
      state: toPublicState(),
    });
  });

  // ---- 4-Tray Servo Medication, LED, Audio & IR Obstacle Sensor Endpoints ----
  app.post('/api/tray/trigger-alarm', (req, res) => {
    const { doseId } = req.body ?? {};
    const target = db.publicState.doses.find((d) => d.id === doseId);
    if (!target) {
      res.status(404).json({ error: 'Không tìm thấy lịch uống thuốc này.' });
      return;
    }
    if (target.taken) {
      res.json({ ok: true, dose: target, state: toPublicState() });
      return;
    }

    const nowTime = formatClockTime(new Date());
    target.alarmActive = true;
    target.dispenseState = 'DISPENSING';
    target.dispensedAt = target.dispensedAt || nowTime;

    const cmd: Esp32PendingCommand = {
      id: `cmd-alarm-${Date.now()}`,
      type: 'OPEN_TRAY',
      trayNumber: target.trayNumber,
      servoAngle: target.servoAngle,
      medicineName: target.medicineName,
      ledOn: true,
      audioAlert: true,
      createdAt: nowTime,
    };
    db.publicState.pendingEsp32Commands = [
      cmd,
      ...db.publicState.pendingEsp32Commands,
    ].slice(0, 12);

    savePersistedData(db);
    res.json({ ok: true, dose: target, command: cmd, state: toPublicState() });
  });

  app.post('/api/tray/ir-cleared', (req, res) => {
    const { doseId, trayNumber } = req.body ?? {};
    const target = doseId
      ? db.publicState.doses.find((d) => d.id === doseId)
      : db.publicState.doses.find(
          (d) =>
            d.trayNumber === Number(trayNumber) && (d.alarmActive || !d.taken)
        );
    if (!target) {
      res.status(404).json({ error: 'Không tìm thấy khay thuốc đang chờ lấy.' });
      return;
    }

    const nowTime = formatClockTime(new Date());
    // IR obstacle detection confirms tray dispense (DISPENSED), NEVER USER_CONFIRMED
    target.alarmActive = false;
    target.dispenseState = 'DISPENSED';
    target.dispensedAt = target.dispensedAt || nowTime;
    target.irClearedAt = nowTime;

    const stopCmd: Esp32PendingCommand = {
      id: `cmd-stop-${Date.now()}`,
      type: 'STOP_ALARM',
      trayNumber: target.trayNumber,
      servoAngle: 0,
      medicineName: target.medicineName,
      ledOn: false,
      audioAlert: false,
      createdAt: nowTime,
    };
    db.publicState.pendingEsp32Commands = [
      stopCmd,
      ...db.publicState.pendingEsp32Commands.filter(
        (c) => c.trayNumber !== target.trayNumber
      ),
    ].slice(0, 12);

    savePersistedData(db);
    res.json({ ok: true, dose: target, command: stopCmd, state: toPublicState() });
  });

  app.post('/api/tray/open', (req, res) => {
    const { doseId } = req.body ?? {};
    const target = db.publicState.doses.find((d) => d.id === doseId);
    if (!target) {
      res.status(404).json({ error: 'Không tìm thấy khay thuốc này.' });
      return;
    }
    if (target.taken) {
      res.status(409).json({
        error: `Khay ${target.trayNumber} đã được xác nhận uống lúc ${target.takenAt || 'trước đó'}.`,
        state: toPublicState(),
      });
      return;
    }

    const nowTime = formatClockTime(new Date());
    target.taken = true;
    target.takenAt = nowTime;
    target.dispenseState = 'USER_CONFIRMED';
    target.alarmActive = false;

    const cmd: Esp32PendingCommand = {
      id: `cmd-confirm-${Date.now()}`,
      type: 'STOP_ALARM',
      trayNumber: target.trayNumber,
      servoAngle: 0,
      medicineName: target.medicineName,
      ledOn: false,
      audioAlert: false,
      createdAt: nowTime,
    };
    db.publicState.pendingEsp32Commands = [
      cmd,
      ...db.publicState.pendingEsp32Commands,
    ].slice(0, 12);

    savePersistedData(db);
    res.json({ ok: true, dose: target, command: cmd, state: toPublicState() });
  });

  app.post('/api/tray/reset', (_req, res) => {
    db.publicState.doses = db.publicState.doses.map((d) => ({
      ...d,
      taken: false,
      takenAt: undefined,
      dispensedAt: undefined,
      dispenseState: 'WAITING',
      failureReason: undefined,
      alarmActive: false,
      irClearedAt: undefined,
    }));
    db.publicState.pendingEsp32Commands = [];
    savePersistedData(db);
    res.json({ ok: true, state: toPublicState() });
  });

  async function createAndStoreFamilyAlert(params: {
    severity: 'warning' | 'critical';
    title: string;
    reason: string;
    note?: string;
  }): Promise<FamilyHealthAlert> {
    const timestamp = formatClockTime(new Date());
    const patientName =
      db.publicState.medicalRecord.fullNameUpper ||
      db.publicState.emergencyCard.fullName ||
      undefined;
    const smsBody = buildHealthAlertSmsBody({
      patientName,
      reason: params.reason,
      note: params.note,
      timestamp,
    });
    const targets = db.publicState.sosContacts.map((c) => ({
      name: c.name,
      phone: c.phone,
    }));

    let smsWebhookSent = false;
    const webhookUrl = process.env.SMS_WEBHOOK_URL;
    if (webhookUrl && targets.length > 0) {
      try {
        const resp = await fetch(webhookUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            targets,
            message: smsBody,
            severity: params.severity,
          }),
        });
        smsWebhookSent = resp.ok;
      } catch {
        smsWebhookSent = false;
      }
    }

    const alert: FamilyHealthAlert = {
      id: `alert-${Date.now()}`,
      severity: params.severity,
      title: params.title,
      message: params.note?.trim()
        ? `${params.reason} — Ghi chú: ${params.note.trim()}`
        : params.reason,
      smsBody,
      targets,
      channels: ['web', 'sms'],
      smsWebhookSent,
      acknowledged: false,
      timestamp,
    };

    db.publicState.familyAlerts = [
      alert,
      ...db.publicState.familyAlerts,
    ].slice(0, 25);
    return alert;
  }

  // ---- Daily Feeling & Senior Journal Notes + Web/SMS Family Alerts + SOS Logs ----
  app.post('/api/feeling', async (req, res) => {
    const rawMood = req.body?.mood as FeelingMood | 'Ghi chú' | undefined;
    const note = String(req.body?.note || '').trim();
    if (
      rawMood !== 'Khỏe' &&
      rawMood !== 'Tạm ổn' &&
      rawMood !== 'Hơi mệt' &&
      rawMood !== 'Ghi chú'
    ) {
      res.status(400).json({ error: 'Trạng thái cảm nhận không hợp lệ.' });
      return;
    }
    if (rawMood === 'Ghi chú' && !note) {
      res.status(400).json({ error: 'Vui lòng nhập nội dung ghi chú trước khi lưu.' });
      return;
    }
    const log = {
      id: `feel-${Date.now()}`,
      mood: rawMood,
      ...(note ? { note } : {}),
      timestamp: formatClockTime(new Date()),
    };
    db.publicState.feelingLogs = [log, ...db.publicState.feelingLogs].slice(0, 30);

    let alert: FamilyHealthAlert | undefined;
    if (rawMood === 'Hơi mệt') {
      alert = await createAndStoreFamilyAlert({
        severity: 'warning',
        title: 'Sức khỏe người cao tuổi không ổn định (Hơi mệt)',
        reason: 'Báo trạng thái Hơi mệt',
        note,
      });
    }

    savePersistedData(db);
    res.json({ ok: true, log, ...(alert ? { alert } : {}), state: toPublicState() });
  });

  app.post('/api/alerts/notify', async (req, res) => {
    const body = req.body ?? {};
    const severity = body.severity === 'critical' ? 'critical' : 'warning';
    const title =
      String(body.title || '').trim() || 'Cảnh báo sức khỏe người cao tuổi';
    const reason =
      String(body.reason || '').trim() || 'Sức khỏe không tốt, cần người thân kiểm tra';
    const note = String(body.note || '').trim();

    const alert = await createAndStoreFamilyAlert({
      severity,
      title,
      reason,
      note: note || undefined,
    });
    savePersistedData(db);
    res.json({ ok: true, alert, state: toPublicState() });
  });

  app.post('/api/alerts/ack', (req, res) => {
    const { alertId } = req.body ?? {};
    db.publicState.familyAlerts = db.publicState.familyAlerts.map((a) =>
      !alertId || a.id === alertId ? { ...a, acknowledged: true } : a
    );
    savePersistedData(db);
    res.json({ ok: true, state: toPublicState() });
  });

  app.post('/api/sos', async (req, res) => {
    const status = req.body?.status as
      | 'countdown'
      | 'dispatched'
      | 'cancelled'
      | undefined;
    if (
      status !== 'countdown' &&
      status !== 'dispatched' &&
      status !== 'cancelled'
    ) {
      res.status(400).json({ error: 'Trạng thái SOS không hợp lệ.' });
      return;
    }
    const primaryContact = db.publicState.sosContacts[0];
    const configuredTotal = db.publicState.sosContacts.length + 1; // configured contacts + 115
    const customTarget = req.body?.contactName
      ? String(req.body.contactName).trim()
      : undefined;
    const sentCount =
      status === 'dispatched'
        ? typeof req.body?.sentCount === 'number'
          ? req.body.sentCount
          : configuredTotal
        : 0;
    const event = {
      id: `sos-${Date.now()}`,
      status,
      timestamp: formatClockTime(new Date()),
      contactName: customTarget || primaryContact?.name || 'Cấp cứu 115',
      sentCount,
      totalTargets: configuredTotal,
    };
    db.publicState.sosEvents = [event, ...db.publicState.sosEvents].slice(0, 20);

    let alert: FamilyHealthAlert | undefined;
    if (status === 'dispatched') {
      alert = await createAndStoreFamilyAlert({
        severity: 'critical',
        title: 'KHẨN CẤP SOS — Cần liên hệ ngay!',
        reason: `Đã kích hoạt SOS khẩn cấp tới ${event.contactName}`,
      });
    }

    savePersistedData(db);
    res.json({ ok: true, event, ...(alert ? { alert } : {}), state: toPublicState() });
  });

  // ---- Custom Reference Medical Documents (Add & Cite Official Sources/Links) ----
  app.post('/api/docs', (req, res) => {
    const body = req.body ?? {};
    const category = (
      ['emergency', 'respiratory', 'medication', 'daily'].includes(body.category)
        ? body.category
        : 'daily'
    ) as CustomMedicalDoc['category'];
    const title = String(body.title || '').trim();
    const citationOrg = String(body.citationOrg || '').trim();
    const citationUrl = String(body.citationUrl || '').trim();
    const citationTitle = String(body.citationTitle || '').trim() || title;
    const citationRef = String(body.citationRef || '').trim() || 'Tài liệu tham khảo gia đình thêm';

    const rawSummary = Array.isArray(body.summaryPoints)
      ? body.summaryPoints.map(String)
      : String(body.summaryPoints || '')
          .split('\n')
          .map((s) => s.trim())
          .filter(Boolean);

    if (!title || rawSummary.length === 0 || !citationOrg || !citationUrl) {
      res.status(400).json({
        error:
          'Vui lòng nhập đầy đủ Tiêu đề, Tóm tắt nội dung, Nguồn gốc tài liệu và Đường link dẫn bài báo.',
      });
      return;
    }

    if (!/^https?:\/\/\S+/i.test(citationUrl)) {
      res.status(400).json({
        error: 'Đường link dẫn bài báo phải bắt đầu bằng https:// hoặc http://',
      });
      return;
    }

    const toList = (val: unknown): string[] =>
      Array.isArray(val)
        ? val.map((x) => String(x).trim()).filter(Boolean)
        : String(val || '')
            .split('\n')
            .map((s) => s.trim())
            .filter(Boolean);

    const newDoc: CustomMedicalDoc = {
      id: `custom-doc-${Date.now()}`,
      category,
      categoryLabel: normalizeDocCategoryLabel(category),
      title,
      summaryPoints: rawSummary,
      warningSigns: toList(body.warningSigns),
      firstAidSteps: toList(body.firstAidSteps),
      avoidActions: toList(body.avoidActions),
      citationTitle,
      citationOrg,
      citationRef,
      citationUrl,
      createdAt: formatClockTime(new Date()),
    };

    db.publicState.customDocs = [newDoc, ...db.publicState.customDocs].slice(0, 40);
    savePersistedData(db);
    res.json({ ok: true, doc: newDoc, state: toPublicState() });
  });

  app.delete('/api/docs/:id', (req, res) => {
    const id = req.params.id;
    db.publicState.customDocs = db.publicState.customDocs.filter((d) => d.id !== id);
    savePersistedData(db);
    res.json({ ok: true, state: toPublicState() });
  });

  // ---- Health Assistant (Trợ lý sức khỏe - Reference Guidance Only) ----
  app.post('/api/doctor/ask', async (req, res) => {
    const body = req.body ?? {};
    const question = String(body.question || '').trim();
    const hasLiveData =
      typeof body.hasLiveData === 'boolean' ? body.hasLiveData : true;
    const isEsp32Online =
      typeof body.isEsp32Online === 'boolean' ? body.isEsp32Online : false;

    if (!question) {
      res.status(400).json({
        error: 'Vui lòng nhập hoặc nói câu hỏi sức khỏe của bác.',
      });
      return;
    }

    const sensorCtx =
      body.sensorContext && typeof body.sensorContext === 'object'
        ? (body.sensorContext as Record<string, unknown>)
        : {};
    const tempVal = Number(
      sensorCtx.temperature ?? db.publicState.environment.temperature ?? 0
    );
    const humVal = Number(
      sensorCtx.humidity ?? db.publicState.environment.humidity ?? 0
    );
    const adcVal = Number(
      sensorCtx.mq135Adc ?? db.publicState.environment.mq135Adc ?? 0
    );
    const aqiVal = Number(sensorCtx.aqi ?? db.publicState.environment.aqi ?? 0);
    const fanLabel = String(
      sensorCtx.fanLabel || db.publicState.purifier.levelLabel || 'Chưa xác nhận'
    );
    const traySummary =
      typeof body.trayContext === 'string' && body.trayContext.trim()
        ? body.trayContext.trim()
        : db.publicState.doses
            .map(
              (d) =>
                `Khay ${d.trayNumber} (${d.time} ${d.period}): ${d.medicineName} (${d.quantity || '1 viên'}) - ${d.taken ? 'USER_CONFIRMED' : d.dispenseState || 'WAITING'}`
            )
            .join('; ');

    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
      res.json({
        answer: buildFallbackDoctorReply(question, {
          dataMode: 'REAL',
          hasLiveData,
          isEsp32Online,
        }),
        source: 'local',
      });
      return;
    }

    try {
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          },
        },
      });

      const modeDescriptor = !hasLiveData
        ? 'THIẾT BỊ SMART_HEALTHCARE_01: Đang chờ gói dữ liệu đầu tiên từ Firebase.'
        : isEsp32Online
          ? 'THIẾT BỊ SMART_HEALTHCARE_01: Đang ONLINE thời gian thực.'
          : 'THIẾT BỊ SMART_HEALTHCARE_01: Đang OFFLINE — không có dữ liệu cảm biến trực tiếp hiện tại.';

      const telemetryLine =
        !hasLiveData || !isEsp32Online
          ? 'Không có chỉ số cảm biến trực tiếp hiện tại.'
          : `DHT22: ${tempVal}°C, độ ẩm ${humVal}%; MQ-135: ${adcVal} ADC (${aqiVal} AQI); Quạt lọc: ${fanLabel}.`;

      const response = await Promise.race([
        ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: `Câu hỏi: "${question}"\n\nNgữ cảnh hệ thống:\n- ${modeDescriptor}\n- Chỉ số cảm biến: ${telemetryLine}\n- Lịch 4 khay thuốc: ${traySummary}`,
          config: {
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            systemInstruction: [
              'Bạn là Trợ lý sức khỏe gia đình SMART HEALTHCARE dành cho người cao tuổi Việt Nam và người chăm sóc.',
              'Nhiệm vụ chính: (1) Giải thích dễ hiểu các chỉ số môi trường DHT22 (nhiệt độ °C, độ ẩm %), MQ-135 (tín hiệu khí/mùi theo ADC 0-4095, KHÔNG phải cảm biến bụi PM2.5) và trạng thái quạt 3 mức (Thấp, Trung bình, Cao); (2) Hướng dẫn cách sử dụng hộp 4 khay thuốc và phân biệt trạng thái "Đã phát" qua cảm biến hồng ngoại với "Đã xác nhận uống", nút SOS; (3) Giải đáp thắc mắc sức khỏe thường thức đúng trọng tâm.',
              'QUY TẮC AN TOÀN BẮT BUỘC:',
              '- TUYỆT ĐỐI KHÔNG tự chẩn đoán bệnh thay bác sĩ và KHÔNG kê đơn hay tự ý khuyên thay đổi/tăng/giảm liều thuốc.',
              '- Nếu thiết bị chưa có dữ liệu hoặc đang OFFLINE, không suy diễn chỉ số cũ như dữ liệu trực tiếp.',
              '- Luôn nhấn mạnh thông tin chỉ mang tính chất tham khảo và khuyên liên hệ bác sĩ/115 khi có triệu chứng nguy hiểm.',
              '- Dùng tiếng Việt ấm áp, kính trọng (xưng "Trợ lý sức khỏe", gọi "bác"), trình bày 3-5 ý rõ ràng, KHÔNG dùng ký tự markdown (*, #, `).',
            ].join('\n'),
          },
        }),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 6500)),
      ]);

      const cleanText =
        response && response.text
          ? response.text.replace(/[*#`]/g, '').trim()
          : '';
      res.json({
        answer:
          cleanText ||
          buildFallbackDoctorReply(question, {
            dataMode: 'REAL',
            hasLiveData,
            isEsp32Online,
          }),
        source: cleanText ? 'gemini' : 'fallback',
      });
    } catch (err) {
      console.error('Gemini Assistant error:', err);
      res.json({
        answer: buildFallbackDoctorReply(question, {
          dataMode: 'REAL',
          hasLiveData,
          isEsp32Online,
        }),
        source: 'fallback',
      });
    }
  });

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found' });
  });

  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.use((_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`SMART HEALTHCARE server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
