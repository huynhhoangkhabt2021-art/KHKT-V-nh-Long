import {
  Activity,
  Bell,
  CheckCircle2,
  Cpu,
  Fan,
  FileWarning,
  Lock,
  Minus,
  Moon,
  PhoneCall,
  Plus,
  RefreshCw,
  Save,
  Sliders,
  Sun,
  Type,
  Volume2,
  Wifi,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import type {
  AdminHardwareConfig,
  DeviceConnectionStatus,
  GeneralAppSettings,
  PurifierLevel,
  SosContact,
  SyncStatusState,
  UserRole,
} from '../../types/health';
import {
  canPerformAdminAction,
  DEFAULT_DEVICE_ID,
  FAN_LEVEL_NAMES,
} from '../../utils/telemetryModeLogic';

interface WebSettingsSectionProps {
  mode: 'general' | 'advanced';
  darkMode: boolean;
  userRole?: UserRole | null;
  fontSize: number;
  generalSettings: GeneralAppSettings;
  adminHardwareConfig: AdminHardwareConfig;
  sosContacts: SosContact[];
  deviceStatus: DeviceConnectionStatus;
  syncStatus: SyncStatusState;
  onToggleDarkMode: () => void;
  onChangeFontSize: (nextSize: number) => void;
  onSaveGeneralSettings: (next: GeneralAppSettings) => Promise<void>;
  onSaveSosContacts: (contacts: SosContact[]) => Promise<void>;
  onSaveAdminHardwareConfig: (
    next: AdminHardwareConfig,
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
  ) => Promise<void>;
  onOpenAuth?: () => void;
}

export function WebSettingsSection({
  mode,
  darkMode,
  userRole,
  fontSize,
  generalSettings,
  adminHardwareConfig,
  sosContacts,
  deviceStatus,
  syncStatus,
  onToggleDarkMode,
  onChangeFontSize,
  onSaveGeneralSettings,
  onSaveSosContacts,
  onSaveAdminHardwareConfig,
  onOpenAuth,
}: WebSettingsSectionProps) {
  const isAdmin = canPerformAdminAction(userRole);

  // General Settings local form state
  const [volume, setVolume] = useState(generalSettings.volume);
  const [soundAlerts, setSoundAlerts] = useState(generalSettings.soundAlertsEnabled);
  const [browserNotify, setBrowserNotify] = useState(
    generalSettings.browserNotificationsEnabled
  );
  const [newContactName, setNewContactName] = useState('');
  const [newContactRelation, setNewContactRelation] = useState('Người thân');
  const [newContactPhone, setNewContactPhone] = useState('');
  const [savingGeneral, setSavingGeneral] = useState(false);

  // Advanced Admin Settings local form state
  const [hwDraft, setHwDraft] = useState<AdminHardwareConfig>(adminHardwareConfig);
  const [wifiPasswordDraft, setWifiPasswordDraft] = useState('');
  const [busyHardware, setBusyHardware] = useState(false);

  const [notice, setNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    setVolume(generalSettings.volume);
    setSoundAlerts(generalSettings.soundAlertsEnabled);
    setBrowserNotify(generalSettings.browserNotificationsEnabled);
  }, [generalSettings]);

  useEffect(() => {
    setHwDraft(adminHardwareConfig);
  }, [adminHardwareConfig]);

  const cardSurface = darkMode
    ? 'bg-slate-900 border-slate-700 text-white'
    : 'bg-white border-slate-200 text-[#0F172A]';
  const subSurface = darkMode
    ? 'bg-slate-800 border-slate-700 text-slate-100'
    : 'bg-[#F8FAFC] border-slate-200 text-[#0F172A]';
  const inputSurface = darkMode
    ? 'bg-slate-950 border-slate-600 text-white'
    : 'bg-white border-slate-300 text-[#0F172A]';

  const handleSaveGeneral = async () => {
    setSavingGeneral(true);
    setErrorMsg(null);
    try {
      let nextNotify = browserNotify;
      if (
        nextNotify &&
        typeof window !== 'undefined' &&
        'Notification' in window &&
        window.Notification.permission === 'default'
      ) {
        const perm = await window.Notification.requestPermission();
        if (perm !== 'granted') {
          nextNotify = false;
          setBrowserNotify(false);
        }
      }
      await onSaveGeneralSettings({
        volume,
        soundAlertsEnabled: soundAlerts,
        browserNotificationsEnabled: nextNotify,
      });
      setNotice('Đã lưu cài đặt thông thường (Âm lượng, thông báo & hiển thị).');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Không thể lưu cài đặt.');
    } finally {
      setSavingGeneral(false);
    }
  };

  const handleAddSosContact = async () => {
    const cleanPhone = newContactPhone.trim();
    const cleanName = newContactName.trim();
    if (!cleanName || !cleanPhone) {
      setErrorMsg('Vui lòng nhập đầy đủ Tên và Số điện thoại người thân.');
      return;
    }
    setErrorMsg(null);
    setSavingGeneral(true);
    try {
      const next: SosContact[] = [
        ...sosContacts,
        {
          id: `sos-${Date.now()}`,
          name: cleanName,
          relationship: newContactRelation.trim() || 'Người thân',
          phone: cleanPhone,
          priority: sosContacts.length + 1,
        },
      ];
      await onSaveSosContacts(next);
      setNewContactName('');
      setNewContactPhone('');
      setNotice(`Đã thêm số liên hệ khẩn cấp: ${cleanName} (${cleanPhone}).`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Không thể lưu số SOS.');
    } finally {
      setSavingGeneral(false);
    }
  };

  const handleRemoveSosContact = async (id: string) => {
    setSavingGeneral(true);
    try {
      await onSaveSosContacts(sosContacts.filter((c) => c.id !== id));
      setNotice('Đã xóa số điện thoại khỏi danh sách SOS.');
    } finally {
      setSavingGeneral(false);
    }
  };

  const handleAdminCommand = async (
    actionType:
      | 'SYNC_CONFIG'
      | 'CHECK_SENSORS'
      | 'MOTOR_TEST'
      | 'CALIBRATE_SERVO'
      | 'CLEAR_ERRORS',
    motorLevel?: PurifierLevel
  ) => {
    if (!isAdmin || busyHardware) return;
    setBusyHardware(true);
    setErrorMsg(null);
    try {
      const nowTime = new Date().toLocaleTimeString('vi-VN', {
        hour: '2-digit',
        minute: '2-digit',
      });
      let updated: AdminHardwareConfig = { ...hwDraft, deviceId: DEFAULT_DEVICE_ID };
      if (actionType === 'CHECK_SENSORS') {
        updated = {
          ...updated,
          lastSensorCheckAt: nowTime,
          lastSensorCheckResult:
            deviceStatus === 'ONLINE'
              ? 'Đã gửi yêu cầu kiểm tra DHT22, MQ-135 & IR tới thiết bị.'
              : 'Đã xếp hàng lệnh kiểm tra — thiết bị sẽ chạy ngay khi ONLINE.',
        };
      } else if (actionType === 'MOTOR_TEST' && motorLevel !== undefined) {
        updated = {
          ...updated,
          lastMotorTestLevel: motorLevel,
          lastMotorTestAt: nowTime,
        };
      } else if (actionType === 'CLEAR_ERRORS') {
        updated = {
          ...updated,
          errorLogs: [],
        };
      }

      await onSaveAdminHardwareConfig(updated, {
        type: actionType,
        motorLevel,
        ...(wifiPasswordDraft.trim() ? { wifiPassword: wifiPasswordDraft.trim() } : {}),
      });
      setWifiPasswordDraft('');
      setNotice(
        actionType === 'CHECK_SENSORS'
          ? 'Đã gửi lệnh kiểm tra cảm biến tới SMART_HEALTHCARE_01.'
          : actionType === 'MOTOR_TEST'
            ? `Đã gửi lệnh kiểm tra động cơ quạt (${FAN_LEVEL_NAMES[motorLevel ?? 0]}) qua Firebase.`
            : actionType === 'CALIBRATE_SERVO'
              ? 'Đã đồng bộ góc hiệu chỉnh Servo 4 khay lên Firebase.'
              : actionType === 'CLEAR_ERRORS'
                ? 'Đã xóa nhật ký lỗi phần cứng.'
                : 'Đã đồng bộ cấu hình phần cứng lên Firebase.'
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Không thể đồng bộ cấu hình Admin.'
      );
    } finally {
      setBusyHardware(false);
    }
  };

  if (mode === 'advanced' && !isAdmin) {
    return (
      <section
        aria-label="Cài đặt nâng cao chỉ dành cho Quản trị viên"
        className={`rounded-[24px] border p-8 text-center flex flex-col items-center gap-4 ${cardSurface}`}
      >
        <span className="w-14 h-14 rounded-2xl bg-[#FFFBEB] text-[#B45309] flex items-center justify-center">
          <Lock className="w-7 h-7" aria-hidden="true" />
        </span>
        <h2 className="text-[1.4rem] font-extrabold">
          Cài đặt nâng cao (Chỉ Quản trị viên)
        </h2>
        <p className="text-[0.96rem] opacity-85 max-w-[52ch]">
          Khu vực cấu hình Wi-Fi, kiểm tra cảm biến, hiệu chỉnh Servo và kiểm tra động cơ của thiết bị {DEFAULT_DEVICE_ID} chỉ dành cho tài khoản Quản trị viên (Admin).
        </p>
        {onOpenAuth && (
          <button
            type="button"
            onClick={onOpenAuth}
            className="min-h-[46px] px-5 py-2.5 rounded-xl bg-[#0D9488] hover:bg-[#0F766E] text-white font-extrabold text-[0.94rem]"
          >
            Đăng nhập Quản trị viên (Admin)
          </button>
        )}
      </section>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      {notice && (
        <div
          role="status"
          className="rounded-2xl bg-[#F0FDF4] border border-[#16A34A]/35 px-5 py-3.5 text-[0.95rem] font-bold text-[#15803D]"
        >
          {notice}
        </div>
      )}
      {errorMsg && (
        <div
          role="alert"
          className="rounded-2xl bg-[#FEF2F2] border border-red-300 px-5 py-3.5 text-[0.95rem] font-bold text-[#991B1B]"
        >
          {errorMsg}
        </div>
      )}

      {mode === 'general' ? (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
          {/* Card 1: Volume, Notifications & Display */}
          <section
            aria-label="Âm lượng, cỡ chữ và thông báo"
            className={`rounded-[24px] p-6 border shadow-sm flex flex-col gap-5 ${cardSurface}`}
          >
            <div>
              <h2 className="text-[1.3rem] font-extrabold">
                Cài đặt thông thường
              </h2>
              <p className="text-[0.88rem] opacity-75">
                Tùy chỉnh âm lượng đọc nhắc, kích thước chữ, giao diện Sáng/Tối và thông báo.
              </p>
            </div>

            {/* Volume */}
            <div className={`rounded-2xl border p-4 flex flex-col gap-3 ${subSurface}`}>
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="setting-volume"
                  className="font-extrabold text-[0.98rem] flex items-center gap-2"
                >
                  <Volume2 className="w-5 h-5 text-[#0D9488]" aria-hidden="true" />
                  <span>Âm lượng giọng đọc &amp; nhắc thuốc</span>
                </label>
                <span className="font-extrabold text-[1rem] tabular-nums text-[#0D9488]">
                  {volume}%
                </span>
              </div>
              <input
                id="setting-volume"
                type="range"
                min={0}
                max={100}
                step={5}
                value={volume}
                onChange={(e) => setVolume(Number(e.target.value))}
                className="w-full accent-[#0D9488]"
              />
              <label className="flex items-center gap-2.5 text-[0.92rem] font-semibold cursor-pointer">
                <input
                  type="checkbox"
                  checked={soundAlerts}
                  onChange={(e) => setSoundAlerts(e.target.checked)}
                  className="w-5 h-5 accent-[#0D9488]"
                />
                <span>Bật âm thanh nhắc khi đến giờ uống thuốc / có cảnh báo</span>
              </label>
            </div>

            {/* Font size */}
            <div className={`rounded-2xl border p-4 flex flex-col gap-3 ${subSurface}`}>
              <div className="flex items-center gap-2 font-extrabold text-[0.98rem]">
                <Type className="w-5 h-5 text-[#0D9488] shrink-0" aria-hidden="true" />
                <span>Kích thước chữ ({fontSize}px)</span>
              </div>
              <div className="grid grid-cols-3 gap-2.5">
                <button
                  type="button"
                  onClick={() => onChangeFontSize(Math.max(15, fontSize - 2))}
                  className={`min-h-[44px] rounded-xl border font-bold text-[0.9rem] flex items-center justify-center gap-1 ${inputSurface}`}
                >
                  <Minus className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>Nhỏ hơn</span>
                </button>
                <button
                  type="button"
                  onClick={() => onChangeFontSize(16)}
                  className="min-h-[44px] rounded-xl bg-[#F0FDFA] hover:bg-[#CCFBF1] text-[#0F766E] font-bold text-[0.9rem]"
                >
                  Cỡ chuẩn
                </button>
                <button
                  type="button"
                  onClick={() => onChangeFontSize(Math.min(22, fontSize + 2))}
                  className="min-h-[44px] rounded-xl bg-[#0D9488] hover:bg-[#0F766E] text-white font-bold text-[0.9rem] flex items-center justify-center gap-1"
                >
                  <Plus className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>Chữ lớn</span>
                </button>
              </div>
            </div>

            {/* Browser Notifications & Light/Dark */}
            <div className={`rounded-2xl border p-4 flex flex-col gap-3 ${subSurface}`}>
              <label className="flex items-center gap-2.5 text-[0.94rem] font-bold cursor-pointer">
                <input
                  type="checkbox"
                  checked={browserNotify}
                  onChange={(e) => setBrowserNotify(e.target.checked)}
                  className="w-5 h-5 accent-[#0D9488]"
                />
                <Bell className="w-4 h-4 text-[#0D9488] shrink-0" aria-hidden="true" />
                <span>Bật thông báo trình duyệt khi có cảnh báo mới</span>
              </label>

              <div className="pt-2 border-t border-slate-200/70 flex items-center justify-between gap-3">
                <span className="font-bold text-[0.94rem]">Màu giao diện</span>
                <button
                  type="button"
                  onClick={onToggleDarkMode}
                  className={`min-h-[44px] px-4 rounded-xl border font-bold text-[0.9rem] flex items-center gap-2 whitespace-nowrap ${inputSurface}`}
                >
                  {darkMode ? (
                    <>
                      <Sun className="w-4 h-4 text-amber-400 shrink-0" aria-hidden="true" />
                      <span>Giao diện Sáng</span>
                    </>
                  ) : (
                    <>
                      <Moon className="w-4 h-4 text-[#0056B3] shrink-0" aria-hidden="true" />
                      <span>Giao diện Tối</span>
                    </>
                  )}
                </button>
              </div>
            </div>

            <button
              type="button"
              onClick={() => void handleSaveGeneral()}
              disabled={savingGeneral}
              className="min-h-[48px] rounded-xl bg-[#0D9488] hover:bg-[#0F766E] disabled:opacity-60 text-white font-extrabold text-[0.96rem] flex items-center justify-center gap-2"
            >
              <Save className="w-5 h-5 shrink-0" aria-hidden="true" />
              <span>{savingGeneral ? 'Đang lưu...' : 'Lưu cài đặt thông thường'}</span>
            </button>
          </section>

          {/* Card 2: Relatives SOS Phone Numbers */}
          <section
            aria-label="Số điện thoại người thân SOS"
            className={`rounded-[24px] p-6 border shadow-sm flex flex-col gap-4 ${cardSurface}`}
          >
            <div className="flex items-center gap-2 font-extrabold text-[1.2rem] text-[#DC2626]">
              <PhoneCall className="w-5 h-5 shrink-0" aria-hidden="true" />
              <span>Số điện thoại người thân (SOS)</span>
            </div>
            <p className="text-[0.88rem] opacity-80">
              Các số dưới đây dùng cho nút Cấp cứu SOS và gửi cảnh báo sức khỏe khẩn cấp cho gia đình.
            </p>

            {sosContacts.length === 0 ? (
              <p className={`rounded-xl border p-4 text-[0.92rem] opacity-80 ${subSurface}`}>
                Chưa có số điện thoại người thân nào được thêm.
              </p>
            ) : (
              <ul className="flex flex-col gap-2.5">
                {sosContacts.map((c) => (
                  <li
                    key={c.id}
                    className={`rounded-xl border px-4 py-3 flex items-center justify-between gap-3 ${subSurface}`}
                  >
                    <div>
                      <p className="font-extrabold text-[0.96rem]">
                        {c.name} ({c.relationship})
                      </p>
                      <p className="text-[0.9rem] font-bold text-[#0D9488] tabular-nums">
                        {c.phone}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleRemoveSosContact(c.id)}
                      disabled={savingGeneral}
                      className="min-h-[40px] px-3 rounded-xl border border-red-200 text-[#DC2626] font-bold text-[0.84rem] hover:bg-red-50"
                    >
                      Xóa
                    </button>
                  </li>
                ))}
              </ul>
            )}

            <div className={`rounded-2xl border p-4 flex flex-col gap-3 ${subSurface}`}>
              <p className="font-extrabold text-[0.94rem]">Thêm số người thân mới</p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <input
                  type="text"
                  value={newContactName}
                  onChange={(e) => setNewContactName(e.target.value)}
                  placeholder="Tên (VD: Anh Minh)"
                  className={`min-h-[44px] rounded-xl border px-3 text-[0.92rem] ${inputSurface}`}
                />
                <input
                  type="text"
                  value={newContactRelation}
                  onChange={(e) => setNewContactRelation(e.target.value)}
                  placeholder="Quan hệ (Con trai / Bác sĩ)"
                  className={`min-h-[44px] rounded-xl border px-3 text-[0.92rem] ${inputSurface}`}
                />
              </div>
              <div className="flex flex-wrap gap-2.5">
                <input
                  type="tel"
                  value={newContactPhone}
                  onChange={(e) => setNewContactPhone(e.target.value)}
                  placeholder="Số điện thoại (VD: 0912345678)"
                  className={`flex-1 min-w-[180px] min-h-[44px] rounded-xl border px-3 text-[0.92rem] tabular-nums ${inputSurface}`}
                />
                <button
                  type="button"
                  onClick={() => void handleAddSosContact()}
                  disabled={savingGeneral}
                  className="min-h-[44px] px-4 rounded-xl bg-[#DC2626] hover:bg-[#B91C1C] text-white font-bold text-[0.9rem]"
                >
                  Thêm số SOS
                </button>
              </div>
            </div>
          </section>
        </div>
      ) : (
        /* Advanced Settings (Admin Only — Zero code blocks, zero API keys, zero GPIO pinouts, zero USB Serial) */
        <div className="flex flex-col gap-6">
          {/* Device & Firebase Status Overview */}
          <div className={`rounded-[24px] p-6 border shadow-sm grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 ${cardSurface}`}>
            <div className={`rounded-xl border p-4 ${subSurface}`}>
              <p className="text-[0.8rem] font-bold opacity-75">Mã thiết bị</p>
              <p className="text-[1.1rem] font-extrabold text-[#0D9488] mt-1">
                {DEFAULT_DEVICE_ID}
              </p>
            </div>
            <div className={`rounded-xl border p-4 ${subSurface}`}>
              <p className="text-[0.8rem] font-bold opacity-75">Trạng thái kết nối</p>
              <p className="text-[1.1rem] font-extrabold mt-1">
                {deviceStatus === 'ONLINE'
                  ? 'ONLINE'
                  : deviceStatus === 'WAITING'
                    ? 'Đang chờ dữ liệu'
                    : 'OFFLINE'}
              </p>
            </div>
            <div className={`rounded-xl border p-4 ${subSurface}`}>
              <p className="text-[0.8rem] font-bold opacity-75">Trạng thái Firebase</p>
              <p className="text-[1rem] font-extrabold mt-1 flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 text-[#16A34A] shrink-0" aria-hidden="true" />
                <span>{syncStatus.message}</span>
              </p>
            </div>
            <div className={`rounded-xl border p-4 ${subSurface}`}>
              <p className="text-[0.8rem] font-bold opacity-75">Phiên bản firmware</p>
              <p className="text-[1.05rem] font-extrabold mt-1">
                {hwDraft.firmwareVersion}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
            {/* Wi-Fi & Sensor Calibration */}
            <section
              aria-label="Cấu hình Wi-Fi và Hiệu chỉnh cảm biến"
              className={`rounded-[24px] p-6 border shadow-sm flex flex-col gap-4 ${cardSurface}`}
            >
              <div className="flex items-center gap-2 font-extrabold text-[1.15rem] text-[#0D9488]">
                <Wifi className="w-5 h-5 shrink-0" aria-hidden="true" />
                <span>Cấu hình Wi-Fi &amp; Hiệu chỉnh cảm biến</span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[0.82rem] font-bold opacity-80 mb-1">
                    Tên Wi-Fi (SSID) thiết bị kết nối
                  </label>
                  <input
                    type="text"
                    value={hwDraft.wifiSsid}
                    onChange={(e) =>
                      setHwDraft((prev) => ({ ...prev, wifiSsid: e.target.value }))
                    }
                    placeholder="VD: NhaGiaDinh_WiFi"
                    className={`w-full min-h-[44px] rounded-xl border px-3 text-[0.94rem] ${inputSurface}`}
                  />
                </div>
                <div>
                  <label className="block text-[0.82rem] font-bold opacity-80 mb-1">
                    Mật khẩu Wi-Fi mới (chỉ gửi lệnh tạm)
                  </label>
                  <input
                    type="password"
                    value={wifiPasswordDraft}
                    onChange={(e) => setWifiPasswordDraft(e.target.value)}
                    placeholder="Để trống nếu giữ nguyên"
                    className={`w-full min-h-[44px] rounded-xl border px-3 text-[0.94rem] ${inputSurface}`}
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 pt-2 border-t border-slate-200/60">
                <div>
                  <label className="block text-[0.82rem] font-bold opacity-80 mb-1">
                    Mốc nền MQ-135 (ADC)
                  </label>
                  <input
                    type="number"
                    min={100}
                    max={3000}
                    value={hwDraft.mq135BaselineAdc}
                    onChange={(e) =>
                      setHwDraft((prev) => ({
                        ...prev,
                        mq135BaselineAdc: Number(e.target.value) || 0,
                      }))
                    }
                    className={`w-full min-h-[44px] rounded-xl border px-3 text-[0.94rem] tabular-nums ${inputSurface}`}
                  />
                </div>
                <div>
                  <label className="block text-[0.82rem] font-bold opacity-80 mb-1">
                    Ngưỡng cảnh báo MQ-135 (ADC)
                  </label>
                  <input
                    type="number"
                    min={500}
                    max={4095}
                    value={hwDraft.mq135AlertThresholdAdc}
                    onChange={(e) =>
                      setHwDraft((prev) => ({
                        ...prev,
                        mq135AlertThresholdAdc: Number(e.target.value) || 0,
                      }))
                    }
                    className={`w-full min-h-[44px] rounded-xl border px-3 text-[0.94rem] tabular-nums ${inputSurface}`}
                  />
                </div>
                <div>
                  <label className="block text-[0.82rem] font-bold opacity-80 mb-1">
                    Bù nhiệt độ DHT22 (°C)
                  </label>
                  <input
                    type="number"
                    step={0.1}
                    min={-10}
                    max={10}
                    value={hwDraft.dhtTempOffset}
                    onChange={(e) =>
                      setHwDraft((prev) => ({
                        ...prev,
                        dhtTempOffset: Number(e.target.value) || 0,
                      }))
                    }
                    className={`w-full min-h-[44px] rounded-xl border px-3 text-[0.94rem] tabular-nums ${inputSurface}`}
                  />
                </div>
                <div>
                  <label className="block text-[0.82rem] font-bold opacity-80 mb-1">
                    Bù độ ẩm DHT22 (%)
                  </label>
                  <input
                    type="number"
                    step={1}
                    min={-25}
                    max={25}
                    value={hwDraft.dhtHumidityOffset}
                    onChange={(e) =>
                      setHwDraft((prev) => ({
                        ...prev,
                        dhtHumidityOffset: Number(e.target.value) || 0,
                      }))
                    }
                    className={`w-full min-h-[44px] rounded-xl border px-3 text-[0.94rem] tabular-nums ${inputSurface}`}
                  />
                </div>
              </div>

              <div className="flex flex-wrap gap-2.5 pt-2">
                <button
                  type="button"
                  disabled={busyHardware}
                  onClick={() => void handleAdminCommand('SYNC_CONFIG')}
                  className="min-h-[44px] flex-1 px-4 rounded-xl bg-[#0D9488] hover:bg-[#0F766E] text-white font-bold text-[0.9rem] flex items-center justify-center gap-2"
                >
                  <Save className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>Đồng bộ cấu hình</span>
                </button>
                <button
                  type="button"
                  disabled={busyHardware}
                  onClick={() => void handleAdminCommand('CHECK_SENSORS')}
                  className="min-h-[44px] px-4 rounded-xl bg-[#0056B3] hover:bg-[#0284C7] text-white font-bold text-[0.9rem] flex items-center justify-center gap-2"
                >
                  <Activity className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>Kiểm tra cảm biến</span>
                </button>
              </div>
              {hwDraft.lastSensorCheckResult && (
                <p className="text-[0.84rem] font-semibold opacity-85">
                  Kiểm tra gần nhất ({hwDraft.lastSensorCheckAt || '--:--'}): {hwDraft.lastSensorCheckResult}
                </p>
              )}
            </section>

            {/* Servo Calibration & Motor Test */}
            <section
              aria-label="Hiệu chỉnh Servo 4 khay và Kiểm tra động cơ"
              className={`rounded-[24px] p-6 border shadow-sm flex flex-col gap-4 ${cardSurface}`}
            >
              <div className="flex items-center gap-2 font-extrabold text-[1.15rem] text-[#0D9488]">
                <Sliders className="w-5 h-5 shrink-0" aria-hidden="true" />
                <span>Hiệu chỉnh Servo &amp; Kiểm tra động cơ</span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                {(['Khay 1 (Sáng)', 'Khay 2 (Trưa)', 'Khay 3 (Chiều)', 'Khay 4 (Tối)'] as const).map(
                  (label, idx) => (
                    <div key={label}>
                      <label className="block text-[0.78rem] font-bold opacity-80 mb-1">
                        {label} (°)
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={180}
                        value={hwDraft.servoAngles[idx]}
                        onChange={(e) => {
                          const val = Math.max(0, Math.min(180, Number(e.target.value) || 0));
                          setHwDraft((prev) => {
                            const nextAngles: [number, number, number, number] = [
                              ...prev.servoAngles,
                            ] as [number, number, number, number];
                            nextAngles[idx] = val;
                            return { ...prev, servoAngles: nextAngles };
                          });
                        }}
                        className={`w-full min-h-[44px] rounded-xl border px-3 text-[0.94rem] tabular-nums ${inputSurface}`}
                      />
                    </div>
                  )
                )}
              </div>

              <button
                type="button"
                disabled={busyHardware}
                onClick={() => void handleAdminCommand('CALIBRATE_SERVO')}
                className="min-h-[44px] rounded-xl bg-[#0D9488] hover:bg-[#0F766E] text-white font-bold text-[0.9rem] flex items-center justify-center gap-2"
              >
                <Cpu className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Lưu &amp; Hiệu chỉnh góc Servo 4 khay</span>
              </button>

              <div className="pt-3 border-t border-slate-200/60 flex flex-col gap-2.5">
                <p className="font-extrabold text-[0.94rem] flex items-center gap-1.5">
                  <Fan className="w-4 h-4 text-[#0D9488] shrink-0" aria-hidden="true" />
                  <span>Kiểm tra động cơ quạt lọc (Gửi lệnh qua Firebase)</span>
                </p>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {([0, 1, 2, 3] as PurifierLevel[]).map((lv) => (
                    <button
                      key={lv}
                      type="button"
                      disabled={busyHardware}
                      onClick={() => void handleAdminCommand('MOTOR_TEST', lv)}
                      className={`min-h-[42px] rounded-xl border font-bold text-[0.84rem] transition-colors ${
                        hwDraft.lastMotorTestLevel === lv
                          ? 'bg-[#0056B3] border-[#0056B3] text-white'
                          : `${subSurface} hover:border-[#0D9488]`
                      }`}
                    >
                      {lv === 0 ? 'Tắt quạt' : `Thử: ${FAN_LEVEL_NAMES[lv]}`}
                    </button>
                  ))}
                </div>
                {hwDraft.lastMotorTestAt && (
                  <p className="text-[0.82rem] opacity-80">
                    Lần kiểm tra gần nhất lúc {hwDraft.lastMotorTestAt}: Mức {FAN_LEVEL_NAMES[hwDraft.lastMotorTestLevel ?? 0]}.
                  </p>
                )}
              </div>
            </section>
          </div>

          {/* Hardware Error Logs */}
          <section
            aria-label="Nhật ký lỗi phần cứng"
            className={`rounded-[24px] p-6 border shadow-sm flex flex-col gap-3 ${cardSurface}`}
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h3 className="text-[1.12rem] font-extrabold flex items-center gap-2">
                <FileWarning className="w-5 h-5 text-[#D97706] shrink-0" aria-hidden="true" />
                <span>Nhật ký lỗi thiết bị ({hwDraft.errorLogs.length})</span>
              </h3>
              {hwDraft.errorLogs.length > 0 && (
                <button
                  type="button"
                  disabled={busyHardware}
                  onClick={() => void handleAdminCommand('CLEAR_ERRORS')}
                  className="min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-300 text-[0.84rem] font-bold flex items-center gap-1.5"
                >
                  <RefreshCw className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>Xóa nhật ký lỗi</span>
                </button>
              )}
            </div>

            {hwDraft.errorLogs.length === 0 ? (
              <p className="text-[0.92rem] opacity-80">
                Hiện chưa có lỗi phần cứng nào được ghi nhận từ {DEFAULT_DEVICE_ID}.
              </p>
            ) : (
              <ul className="divide-y divide-slate-200/70 dark:divide-slate-800 text-[0.9rem]">
                {hwDraft.errorLogs.map((log) => (
                  <li key={log.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2">
                    <span className="font-bold">
                      [{log.code}] {log.message}
                    </span>
                    <span className="text-[0.82rem] opacity-75 tabular-nums">
                      {log.timestamp}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
