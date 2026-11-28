import {
  AlertTriangle,
  BellRing,
  CheckCircle2,
  Clock,
  Cpu,
  History,
  Lightbulb,
  Lock,
  Pill,
  Plus,
  Radio,
  RotateCcw,
  Save,
  Settings,
  Trash2,
  Volume2,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import type {
  DataMode,
  DayPeriod,
  DispenseHistoryEntry,
  MedicationDose,
  SmartHealthState,
  UserRole,
} from '../../types/health';
import {
  DAY_PERIODS,
  getTrayNumberForPeriod,
  groupDosesByPeriod,
} from '../../utils/healthLogic';
import {
  canPerformAdminAction,
  getDispenseStateMeta,
} from '../../utils/telemetryModeLogic';

interface WebMedicationFourTraysSectionProps {
  state: SmartHealthState;
  darkMode: boolean;
  dataMode: DataMode;
  userRole?: UserRole | null;
  dispenseHistory: DispenseHistoryEntry[];
  onTakeDose: (doseId: string) => Promise<void>;
  onTriggerAlarm: (doseId: string) => Promise<void>;
  onMarkDispenseFailed: (doseId: string, reason?: string) => Promise<void>;
  onIrCleared: (doseId: string) => Promise<void>;
  onSaveDoses: (doses: MedicationDose[]) => Promise<void>;
  onResetDoses: () => Promise<void>;
  onOpenSettings: () => void;
  onOpenAuth?: () => void;
}

const PRE_MEAL_QUICK_NOTES = [
  'Ăn no trước khi uống thuốc',
  'Uống trước ăn 30 phút',
  'Đo đường huyết trước khi uống',
  'Uống với nhiều nước ấm',
];

export function WebMedicationFourTraysSection({
  state,
  darkMode,
  dataMode,
  userRole,
  dispenseHistory,
  onTakeDose,
  onTriggerAlarm,
  onMarkDispenseFailed,
  onIrCleared,
  onSaveDoses,
  onResetDoses,
  onOpenSettings,
  onOpenAuth,
}: WebMedicationFourTraysSectionProps) {
  const [editableDoses, setEditableDoses] = useState<MedicationDose[]>(state.doses);
  const [hasUnsavedEdits, setHasUnsavedEdits] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const isAdmin = canPerformAdminAction(userRole);

  useEffect(() => {
    if (!hasUnsavedEdits) {
      setEditableDoses(state.doses);
      return;
    }
    setEditableDoses((prev) =>
      prev.map((localDose) => {
        const remote = state.doses.find((d) => d.id === localDose.id);
        return remote
          ? {
              ...localDose,
              dispenseState: remote.dispenseState,
              dispensedAt: remote.dispensedAt,
              failureReason: remote.failureReason,
              taken: remote.taken,
              takenAt: remote.takenAt,
              alarmActive: remote.alarmActive,
              irClearedAt: remote.irClearedAt,
            }
          : localDose;
      })
    );
  }, [state.doses, hasUnsavedEdits]);

  const grouped = groupDosesByPeriod(editableDoses);
  const totalCount = editableDoses.length;
  const confirmedCount = editableDoses.filter((d) => d.taken).length;
  const dispensedWaitingCount = editableDoses.filter(
    (d) => !d.taken && (d.dispenseState === 'dispensed' || d.alarmActive)
  ).length;
  const activeAlarmCount = editableDoses.filter((d) => d.alarmActive).length;

  const updateDoseField = (
    id: string,
    field: keyof MedicationDose,
    value: string | number
  ) => {
    if (!isAdmin) return;
    setHasUnsavedEdits(true);
    setEditableDoses((prev) =>
      prev.map((d) => (d.id === id ? { ...d, [field]: value } : d))
    );
  };

  const handleAddPackInPeriod = (period: DayPeriod) => {
    if (!isAdmin) return;
    const trayNumber = getTrayNumberForPeriod(period);
    const defaultTimes: Record<DayPeriod, string> = {
      Sáng: '08:30',
      Trưa: '13:00',
      Chiều: '18:00',
      Tối: '21:15',
    };
    const newPack: MedicationDose = {
      id: `tray-${trayNumber}-${Date.now()}`,
      trayNumber,
      period,
      time: defaultTimes[period],
      medicineName: `Túm thuốc bổ sung (${period})`,
      quantity: '1 viên',
      dosageNote: '1 viên theo đơn',
      preMealNote: 'Ăn no trước khi uống thuốc',
      servoAngle: (trayNumber - 1) * 45,
      dispenseState: 'waiting',
      taken: false,
      alarmActive: false,
    };
    setHasUnsavedEdits(true);
    setEditableDoses((prev) => [...prev, newPack]);
    setNotice(
      `Đã thêm một lịch mới vào Khay ${trayNumber} · Buổi ${period}. Bấm "Lưu lịch 4 khay" để đồng bộ.`
    );
  };

  const handleRemovePack = (doseId: string, period: DayPeriod) => {
    if (!isAdmin) return;
    const countInPeriod = editableDoses.filter((d) => d.period === period).length;
    if (countInPeriod <= 1) return;
    setHasUnsavedEdits(true);
    setEditableDoses((prev) => prev.filter((d) => d.id !== doseId));
    setNotice('Đã xóa lịch thuốc khỏi danh sách chỉnh sửa. Hãy bấm Lưu để đồng bộ.');
  };

  const handleSaveAll = async () => {
    if (!isAdmin) return;
    setSaving(true);
    try {
      await onSaveDoses(editableDoses);
      setHasUnsavedEdits(false);
      setNotice(
        dataMode === 'REAL'
          ? 'Đã đồng bộ lịch 4 khay thuốc xuống ESP32 qua Firebase Realtime Database (/pillBox).'
          : 'Đã lưu lịch 4 khay thuốc trong chế độ MÔ PHỎNG (SIMULATION).'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleAction = async (
    doseId: string,
    fn: (id: string) => Promise<void>
  ) => {
    if (busyId) return;
    setBusyId(doseId);
    try {
      await fn(doseId);
    } finally {
      setBusyId(null);
    }
  };

  const handleReset = async () => {
    if (!isAdmin) return;
    setResetting(true);
    try {
      setHasUnsavedEdits(false);
      await onResetDoses();
      setNotice('Đã đặt lại tất cả 4 khay thuốc về trạng thái "Chờ" cho ngày mới.');
    } finally {
      setResetting(false);
    }
  };

  const cardSurface = darkMode
    ? 'bg-slate-900 border-slate-700 text-white'
    : 'bg-white border-slate-200 text-[#0F172A]';
  const subCardSurface = darkMode
    ? 'bg-slate-800/80 border-slate-700 text-white'
    : 'bg-[#F8FAFC] border-slate-200 text-[#0F172A]';
  const inputSurface = darkMode
    ? 'bg-slate-900 border-slate-600 text-white disabled:opacity-70'
    : 'bg-white border-slate-300 text-[#0F172A] disabled:bg-slate-100 disabled:text-slate-600';

  return (
    <section
      id="khay-thuoc"
      aria-label="Quản lý 4 khay thuốc thông minh"
      className="max-w-7xl mx-auto px-4 sm:px-6 py-10 flex flex-col gap-6"
    >
      {/* Header & Controls */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-[0.9rem] font-bold text-[#0D9488] flex items-center gap-1.5">
            <Pill className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>
              Chế độ {dataMode} · Phân biệt rõ Đã phát (đẩy khay) &amp; Đã xác nhận uống
            </span>
          </p>
          <h2 className="text-[1.85rem] font-extrabold tracking-tight">
            4 Khay Thuốc Thông Minh ({confirmedCount}/{totalCount} đã xác nhận uống · {dispensedWaitingCount} đã phát chờ uống)
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => void handleSaveAll()}
            disabled={saving || !isAdmin}
            className="min-h-[44px] px-4 py-2 rounded-xl bg-[#0D9488] hover:bg-[#0F766E] disabled:opacity-50 text-white font-bold text-[0.9rem] flex items-center gap-2 shadow-sm whitespace-nowrap"
          >
            <Save className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>
              {saving
                ? 'Đang đồng bộ...'
                : dataMode === 'REAL'
                  ? 'Đồng bộ lịch xuống ESP32'
                  : 'Lưu lịch mô phỏng'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => void handleReset()}
            disabled={resetting || !isAdmin}
            className={`min-h-[44px] px-3.5 py-2 rounded-xl border text-[0.88rem] font-bold flex items-center gap-1.5 whitespace-nowrap disabled:opacity-50 ${
              darkMode
                ? 'bg-slate-800 border-slate-600 text-slate-200 hover:bg-slate-700'
                : 'bg-slate-100 border-slate-200 text-[#334155] hover:bg-slate-200'
            }`}
          >
            <RotateCcw className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>{resetting ? 'Đang đặt lại...' : 'Đặt lại ngày mới'}</span>
          </button>

          <button
            type="button"
            onClick={onOpenSettings}
            className={`min-h-[44px] px-3.5 py-2 rounded-xl border text-[0.88rem] font-bold flex items-center gap-1.5 whitespace-nowrap ${
              darkMode
                ? 'bg-slate-800 border-slate-600 text-teal-300 hover:bg-slate-700'
                : 'bg-[#F0FDFA] border-teal-200 text-[#0F766E] hover:bg-teal-50'
            }`}
          >
            <Settings className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Cài đặt ESP32</span>
          </button>
        </div>
      </div>

      {/* RBAC Notice for Non-Admins */}
      {!isAdmin && (
        <div className="rounded-2xl border border-amber-300 bg-[#FFFBEB] dark:bg-amber-950/40 dark:border-amber-800 px-5 py-3.5 text-[#92400E] dark:text-amber-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 text-[0.92rem] font-bold">
            <Lock className="w-5 h-5 shrink-0" aria-hidden="true" />
            <span>
              Vai trò hiện tại chỉ có quyền <strong>Xem lịch &amp; Xác nhận đã uống thuốc</strong>. Để thêm/sửa/xóa lịch hoặc đẩy khay phần cứng, vui lòng đăng nhập Quản trị viên (Admin).
            </span>
          </div>
          {onOpenAuth && (
            <button
              type="button"
              onClick={onOpenAuth}
              className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-[#0D9488] text-white font-bold text-[0.84rem] whitespace-nowrap"
            >
              Đăng nhập / Đăng ký Admin
            </button>
          )}
        </div>
      )}

      {/* 6-State Medication Lifecycle Explanation */}
      <div
        className={`rounded-2xl border p-4 grid grid-cols-1 md:grid-cols-3 gap-3 text-[0.88rem] ${
          darkMode
            ? 'bg-slate-900 border-slate-700 text-slate-200'
            : 'bg-[#F0FDFA] border-teal-200 text-[#134E4A]'
        }`}
      >
        <div className="flex items-start gap-2.5">
          <Clock className="w-5 h-5 text-[#0D9488] shrink-0 mt-0.5" aria-hidden="true" />
          <span>
            <strong>Chờ → Đến giờ → Đang phát:</strong> Tới khung giờ cài đặt, Servo đẩy khay ra, bật đèn LED và phát loa nhắc.
          </span>
        </div>
        <div className="flex items-start gap-2.5">
          <Lightbulb className="w-5 h-5 text-[#D97706] shrink-0 mt-0.5" aria-hidden="true" />
          <span>
            <strong>Đã phát (Chờ uống) vs Phát thất bại:</strong> Khay đã đẩy ra chưa đồng nghĩa người bệnh đã uống. Nếu kẹt khay sẽ báo <em>Phát thất bại</em>.
          </span>
        </div>
        <div className="flex items-start gap-2.5">
          <Radio className="w-5 h-5 text-[#0056B3] shrink-0 mt-0.5" aria-hidden="true" />
          <span>
            <strong>Đã xác nhận uống:</strong> Chỉ ghi nhận khi cảm biến hồng ngoại báo đã lấy thuốc hoặc người chăm sóc xác nhận uống.
          </span>
        </div>
      </div>

      {notice && (
        <div
          role="status"
          className="rounded-2xl bg-[#F0FDF4] border border-[#16A34A]/35 px-4 py-3 text-[0.95rem] font-bold text-[#15803D]"
        >
          {notice}
        </div>
      )}

      {activeAlarmCount > 0 && (
        <div
          role="alert"
          className="rounded-2xl bg-[#FFFBEB] border-2 border-[#D97706] px-5 py-4 text-[#92400E] flex flex-wrap items-center justify-between gap-3 shadow-sm"
        >
          <div className="flex items-center gap-3 font-extrabold text-[1rem]">
            <span className="w-4 h-4 rounded-full bg-[#DC2626] animate-ping shrink-0" />
            <span>
              Đang có {activeAlarmCount} khay ở trạng thái Đã phát (LED sáng &amp; Loa nhắc) — chờ cảm biến hồng ngoại hoặc người chăm sóc xác nhận đã uống!
            </span>
          </div>
        </div>
      )}

      {/* 4 Tray Panels (Sáng, Trưa, Chiều, Tối) */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {DAY_PERIODS.map((period) => {
          const trayNumber = getTrayNumberForPeriod(period);
          const packs = grouped[period];

          return (
            <section
              key={period}
              aria-label={`Khay ${trayNumber} - Buổi ${period}`}
              className={`rounded-[24px] border p-5 sm:p-6 shadow-sm flex flex-col gap-4 ${cardSurface}`}
            >
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200/70 pb-3">
                <div className="flex items-center gap-2.5">
                  <span className="px-3 py-1 rounded-xl bg-[#0D9488] text-white font-extrabold text-[0.9rem]">
                    Khay {trayNumber} · Buổi {period}
                  </span>
                  <span className="text-[0.86rem] font-bold opacity-75">
                    ({packs.length} lịch)
                  </span>
                </div>

                {isAdmin && (
                  <button
                    type="button"
                    onClick={() => handleAddPackInPeriod(period)}
                    className="min-h-[38px] px-3 py-1.5 rounded-xl bg-[#EFF6FF] hover:bg-[#DBEAFE] border border-[#0284C7]/30 text-[#0056B3] font-bold text-[0.84rem] flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <Plus className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>Thêm lịch thuốc</span>
                  </button>
                )}
              </div>

              <div className="flex flex-col gap-4">
                {packs.map((dose, idx) => {
                  const isBusy = busyId === dose.id;
                  const canDelete = isAdmin && packs.length > 1;
                  const stateMeta = getDispenseStateMeta(dose);

                  const toneBadgeClass =
                    stateMeta.tone === 'green'
                      ? 'bg-[#16A34A] text-white'
                      : stateMeta.tone === 'red'
                        ? 'bg-[#DC2626] text-white'
                        : stateMeta.tone === 'teal'
                          ? 'bg-[#0D9488] text-white'
                          : stateMeta.tone === 'blue'
                            ? 'bg-[#0056B3] text-white'
                            : stateMeta.tone === 'amber'
                              ? 'bg-[#D97706] text-white'
                              : 'bg-slate-200 text-[#334155]';

                  return (
                    <article
                      key={dose.id}
                      className={`rounded-2xl border-2 p-4 flex flex-col gap-3 transition-all ${
                        stateMeta.state === 'failed'
                          ? 'bg-[#FEF2F2] border-[#DC2626] text-[#0F172A]'
                          : stateMeta.state === 'dispensed' || dose.alarmActive
                            ? 'bg-[#FFFBEB] border-[#D97706] text-[#0F172A]'
                            : stateMeta.state === 'confirmed_taken'
                              ? darkMode
                                ? 'bg-[#052E16]/40 border-[#16A34A]/50'
                                : 'bg-[#F0FDF4] border-[#16A34A]/40'
                              : subCardSurface
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <span className="font-extrabold text-[0.95rem] text-[#0056B3] dark:text-sky-300">
                            Lịch #{idx + 1} · Khay {trayNumber}
                          </span>
                          <p className="text-[0.8rem] opacity-80">{stateMeta.description}</p>
                        </div>

                        <div className="flex items-center gap-2">
                          <span
                            className={`px-2.5 py-1 rounded-lg text-[0.78rem] font-extrabold flex items-center gap-1.5 ${toneBadgeClass}`}
                          >
                            {stateMeta.state === 'confirmed_taken' && (
                              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                            )}
                            {(stateMeta.state === 'dispensed' ||
                              stateMeta.state === 'dispensing') && (
                              <Volume2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                            )}
                            {stateMeta.state === 'failed' && (
                              <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                            )}
                            <span>{stateMeta.label}</span>
                          </span>
                          {canDelete && (
                            <button
                              type="button"
                              onClick={() => handleRemovePack(dose.id, period)}
                              aria-label={`Xóa lịch ${dose.medicineName}`}
                              className="min-w-[34px] min-h-[34px] rounded-lg border border-red-200 bg-white text-[#DC2626] hover:bg-red-50 flex items-center justify-center"
                            >
                              <Trash2 className="w-4 h-4" aria-hidden="true" />
                            </button>
                          )}
                        </div>
                      </div>

                      {/* Time, Quantity, Servo Angle */}
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                        <div>
                          <label
                            htmlFor={`time-${dose.id}`}
                            className="block text-[0.78rem] font-bold opacity-80 mb-1"
                          >
                            Giờ uống
                          </label>
                          <input
                            id={`time-${dose.id}`}
                            type="time"
                            disabled={!isAdmin}
                            value={dose.time}
                            onChange={(e) =>
                              updateDoseField(dose.id, 'time', e.target.value)
                            }
                            className={`w-full min-h-[42px] rounded-xl border px-2.5 text-[0.95rem] font-bold tabular-nums ${inputSurface}`}
                          />
                        </div>

                        <div>
                          <label
                            htmlFor={`qty-${dose.id}`}
                            className="block text-[0.78rem] font-bold opacity-80 mb-1"
                          >
                            Số lượng
                          </label>
                          <input
                            id={`qty-${dose.id}`}
                            type="text"
                            disabled={!isAdmin}
                            value={dose.quantity || '1 viên'}
                            onChange={(e) =>
                              updateDoseField(dose.id, 'quantity', e.target.value)
                            }
                            placeholder="VD: 1 viên"
                            className={`w-full min-h-[42px] rounded-xl border px-2.5 text-[0.92rem] font-semibold ${inputSurface}`}
                          />
                        </div>

                        <div>
                          <label
                            htmlFor={`angle-${dose.id}`}
                            className="block text-[0.78rem] font-bold opacity-80 mb-1"
                          >
                            Góc Servo (°)
                          </label>
                          <input
                            id={`angle-${dose.id}`}
                            type="number"
                            disabled={!isAdmin}
                            min={0}
                            max={180}
                            value={dose.servoAngle}
                            onChange={(e) =>
                              updateDoseField(
                                dose.id,
                                'servoAngle',
                                Number(e.target.value)
                              )
                            }
                            className={`w-full min-h-[42px] rounded-xl border px-2.5 text-[0.92rem] tabular-nums ${inputSurface}`}
                          />
                        </div>
                      </div>

                      <div>
                        <label
                          htmlFor={`med-${dose.id}`}
                          className="block text-[0.78rem] font-bold opacity-80 mb-1"
                        >
                          Tên thuốc / Nhóm bệnh
                        </label>
                        <input
                          id={`med-${dose.id}`}
                          type="text"
                          disabled={!isAdmin}
                          value={dose.medicineName}
                          onChange={(e) =>
                            updateDoseField(dose.id, 'medicineName', e.target.value)
                          }
                          placeholder="VD: Thuốc huyết áp + Bảo vệ dạ dày"
                          className={`w-full min-h-[42px] rounded-xl border px-3 text-[0.94rem] font-semibold ${inputSurface}`}
                        />
                      </div>

                      {/* Instructions / Pre-meal Notes */}
                      <div>
                        <label
                          htmlFor={`note-${dose.id}`}
                          className="block text-[0.8rem] font-extrabold text-[#B45309] dark:text-amber-300 mb-1"
                        >
                          Hướng dẫn &amp; Lưu ý trước khi uống:
                        </label>
                        <input
                          id={`note-${dose.id}`}
                          type="text"
                          disabled={!isAdmin}
                          value={dose.preMealNote}
                          onChange={(e) =>
                            updateDoseField(dose.id, 'preMealNote', e.target.value)
                          }
                          placeholder="Ví dụ: Cần ăn no trước khi uống thuốc này..."
                          className={`w-full min-h-[42px] rounded-xl border px-3 text-[0.92rem] ${inputSurface}`}
                        />
                        {isAdmin && (
                          <div className="flex flex-wrap gap-1.5 mt-1.5">
                            {PRE_MEAL_QUICK_NOTES.map((quick) => (
                              <button
                                key={quick}
                                type="button"
                                onClick={() =>
                                  updateDoseField(dose.id, 'preMealNote', quick)
                                }
                                className={`px-2.5 py-1 rounded-lg text-[0.76rem] font-semibold border transition-colors ${
                                  dose.preMealNote === quick
                                    ? 'bg-[#0D9488] text-white border-[#0D9488]'
                                    : darkMode
                                      ? 'bg-slate-900 border-slate-700 text-slate-300 hover:border-[#0D9488]'
                                      : 'bg-white border-slate-200 text-[#475569] hover:border-[#0D9488]'
                                }`}
                              >
                                {quick}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>

                      {/* Dispense vs Confirmed Taken Actions */}
                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        {stateMeta.state === 'confirmed_taken' ? (
                          <button
                            type="button"
                            disabled
                            aria-disabled="true"
                            className="min-h-[44px] flex-1 rounded-xl bg-[#16A34A] text-white px-3 py-2 font-bold text-[0.88rem] flex items-center justify-center gap-2 cursor-not-allowed opacity-95"
                          >
                            <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                            <span>
                              Đã xác nhận uống ({dose.takenAt || 'xong'})
                              {dose.dispensedAt ? ` · Phát lúc ${dose.dispensedAt}` : ''}
                            </span>
                            <Lock className="w-4 h-4 shrink-0" aria-hidden="true" />
                          </button>
                        ) : stateMeta.state === 'dispensed' ||
                          stateMeta.state === 'dispensing' ||
                          dose.alarmActive ? (
                          <>
                            <button
                              type="button"
                              onClick={() => void handleAction(dose.id, onIrCleared)}
                              disabled={isBusy}
                              className="min-h-[46px] flex-1 rounded-xl bg-[#16A34A] hover:bg-[#15803D] text-white px-4 py-2 font-extrabold text-[0.9rem] flex items-center justify-center gap-2 shadow-md"
                            >
                              <Radio className="w-5 h-5 shrink-0" aria-hidden="true" />
                              <span>
                                {isBusy
                                  ? 'Đang xác nhận...'
                                  : 'Xác nhận đã uống thuốc (IR / Chăm sóc)'}
                              </span>
                            </button>
                            {isAdmin && (
                              <button
                                type="button"
                                onClick={() =>
                                  void handleAction(dose.id, (id) =>
                                    onMarkDispenseFailed(id, 'Cảm biến không thấy thuốc rơi ra khay')
                                  )
                                }
                                disabled={isBusy}
                                className="min-h-[44px] rounded-xl bg-[#FEF2F2] border border-red-300 text-[#DC2626] hover:bg-red-100 px-3 py-2 font-bold text-[0.84rem]"
                              >
                                Báo phát thất bại
                              </button>
                            )}
                          </>
                        ) : (
                          <>
                            {isAdmin && (
                              <button
                                type="button"
                                onClick={() => void handleAction(dose.id, onTriggerAlarm)}
                                disabled={isBusy}
                                className="min-h-[44px] flex-1 rounded-xl bg-[#D97706] hover:bg-[#B45309] text-white px-3 py-2 font-bold text-[0.88rem] flex items-center justify-center gap-2"
                              >
                                <BellRing className="w-4 h-4 shrink-0" aria-hidden="true" />
                                <span>
                                  {stateMeta.state === 'failed'
                                    ? 'Thử đẩy lại khay (Đang phát)'
                                    : 'Đẩy khay thuốc (Đã phát)'}
                                </span>
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => void handleAction(dose.id, onTakeDose)}
                              disabled={isBusy}
                              className="min-h-[44px] rounded-xl bg-[#0056B3] hover:bg-[#0284C7] text-white px-4 py-2 font-bold text-[0.88rem] flex items-center justify-center gap-1.5"
                            >
                              <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                              <span>Xác nhận đã uống</span>
                            </button>
                          </>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            </section>
          );
        })}
      </div>

      {/* Dispense History Table */}
      <div className={`rounded-[24px] border p-6 shadow-sm flex flex-col gap-3 ${cardSurface}`}>
        <div className="flex items-center justify-between gap-3">
          <h3 className="text-[1.18rem] font-extrabold flex items-center gap-2">
            <History className="w-5 h-5 text-[#0D9488]" aria-hidden="true" />
            <span>Lịch sử cấp phát &amp; xác nhận uống thuốc ({dataMode})</span>
          </h3>
          <span className="text-[0.84rem] font-bold opacity-75 tabular-nums">
            {dispenseHistory.length} sự kiện
          </span>
        </div>

        {dispenseHistory.length === 0 ? (
          <p className="text-[0.92rem] opacity-75 font-medium">
            Chưa có lịch sử cấp phát nào được ghi nhận ở chế độ {dataMode}.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-[0.88rem]">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-700 text-[0.78rem] uppercase opacity-75">
                  <th className="py-2.5 pr-4 font-extrabold">Thời gian</th>
                  <th className="py-2.5 pr-4 font-extrabold">Khay / Buổi</th>
                  <th className="py-2.5 pr-4 font-extrabold">Thuốc &amp; Số lượng</th>
                  <th className="py-2.5 pr-4 font-extrabold">Trạng thái</th>
                  <th className="py-2.5 font-extrabold">Chi tiết</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/60 dark:divide-slate-800">
                {dispenseHistory.slice(0, 12).map((row) => {
                  const meta = getDispenseStateMeta({
                    id: row.id,
                    trayNumber: row.trayNumber,
                    period: row.period,
                    time: row.timestamp,
                    medicineName: row.medicineName,
                    dosageNote: row.quantity,
                    preMealNote: '',
                    servoAngle: 0,
                    dispenseState: row.state,
                    taken: row.state === 'confirmed_taken',
                  });
                  return (
                    <tr key={row.id}>
                      <td className="py-2.5 pr-4 tabular-nums font-bold whitespace-nowrap">
                        {row.timestamp} · {row.dateKey}
                      </td>
                      <td className="py-2.5 pr-4 font-bold whitespace-nowrap">
                        Khay {row.trayNumber} ({row.period})
                      </td>
                      <td className="py-2.5 pr-4 font-semibold">
                        {row.medicineName} ({row.quantity})
                      </td>
                      <td className="py-2.5 pr-4 font-extrabold whitespace-nowrap">
                        {meta.label}
                      </td>
                      <td className="py-2.5 opacity-85">{row.detail}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Live ESP32 Command Queue */}
      {state.pendingEsp32Commands.length > 0 && (
        <div
          role="status"
          className={`rounded-2xl border p-4 flex flex-wrap items-center justify-between gap-3 ${
            darkMode
              ? 'bg-slate-800 border-teal-700 text-teal-200'
              : 'bg-[#F0FDFA] border-teal-200 text-[#0F766E]'
          }`}
        >
          <div className="flex items-center gap-2.5 text-[0.92rem] font-bold">
            <Cpu className="w-5 h-5 shrink-0" aria-hidden="true" />
            <span>
              Tín hiệu ESP32 gần nhất:{' '}
              {state.pendingEsp32Commands
                .slice(0, 3)
                .map((c) =>
                  c.type === 'STOP_ALARM'
                    ? `STOP_ALARM Khay #${c.trayNumber} (IR xác nhận đã lấy)`
                    : c.type === 'SET_FAN'
                      ? `SET_FAN (${c.fanMode}, Mức ${c.fanLevel})`
                      : `OPEN_TRAY Khay #${c.trayNumber} (${c.servoAngle}° · LED ON · Loa ON)`
                )
                .join(' · ')}
            </span>
          </div>
        </div>
      )}
    </section>
  );
}
