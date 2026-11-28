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
  Trash2,
  Volume2,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import type {
  DayPeriod,
  DispenseHistoryEntry,
  IrTraySensors,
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
  canPerformCaregiverAction,
  DEFAULT_DEVICE_ID,
  getDispenseStateMeta,
  resolveEffectiveDispenseState,
} from '../../utils/telemetryModeLogic';

interface WebMedicationFourTraysSectionProps {
  state: SmartHealthState;
  darkMode: boolean;
  userRole?: UserRole | null;
  irSensors?: IrTraySensors;
  dispenseHistory: DispenseHistoryEntry[];
  onTakeDose: (doseId: string) => Promise<void>;
  onTriggerAlarm: (doseId: string) => Promise<void>;
  onMarkDispenseFailed: (doseId: string, reason?: string) => Promise<void>;
  onIrCleared: (doseId: string) => Promise<void>;
  onSaveDoses: (doses: MedicationDose[]) => Promise<void>;
  onResetDoses: () => Promise<void>;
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
  userRole,
  irSensors,
  dispenseHistory,
  onTakeDose,
  onTriggerAlarm,
  onMarkDispenseFailed,
  onIrCleared,
  onSaveDoses,
  onResetDoses,
  onOpenAuth,
}: WebMedicationFourTraysSectionProps) {
  const [editableDoses, setEditableDoses] = useState<MedicationDose[]>(state.doses);
  const [hasUnsavedEdits, setHasUnsavedEdits] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const canEditSchedule = canPerformCaregiverAction(userRole);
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
  const confirmedCount = editableDoses.filter(
    (d) => resolveEffectiveDispenseState(d) === 'USER_CONFIRMED'
  ).length;
  const dispensedWaitingCount = editableDoses.filter(
    (d) => resolveEffectiveDispenseState(d) === 'DISPENSED'
  ).length;
  const activeAlarmCount = editableDoses.filter((d) => d.alarmActive).length;

  const updateDoseField = (
    id: string,
    field: keyof MedicationDose,
    value: string | number
  ) => {
    if (!canEditSchedule) return;
    setHasUnsavedEdits(true);
    setEditableDoses((prev) =>
      prev.map((d) => (d.id === id ? { ...d, [field]: value } : d))
    );
  };

  const handleAddPackInPeriod = (period: DayPeriod) => {
    if (!canEditSchedule) return;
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
      medicineName: `Thuốc bổ sung (${period})`,
      quantity: '1 viên',
      dosageNote: '1 viên theo đơn',
      preMealNote: 'Ăn no trước khi uống thuốc',
      servoAngle: (trayNumber - 1) * 45,
      dispenseState: 'WAITING',
      taken: false,
      alarmActive: false,
      device_id: DEFAULT_DEVICE_ID,
    };
    setHasUnsavedEdits(true);
    setEditableDoses((prev) => [...prev, newPack]);
    setNotice(
      `Đã thêm lịch mới vào Khay ${trayNumber} (${period}). Bấm "Lưu & Đồng bộ lịch thuốc" để cập nhật thiết bị.`
    );
  };

  const handleRemovePack = (doseId: string, period: DayPeriod) => {
    if (!canEditSchedule) return;
    const countInPeriod = editableDoses.filter((d) => d.period === period).length;
    if (countInPeriod <= 1) return;
    setHasUnsavedEdits(true);
    setEditableDoses((prev) => prev.filter((d) => d.id !== doseId));
    setNotice('Đã xóa lịch khỏi danh sách chỉnh sửa. Hãy bấm Lưu để đồng bộ.');
  };

  const handleSaveAll = async () => {
    if (!canEditSchedule) return;
    setSaving(true);
    try {
      await onSaveDoses(editableDoses);
      setHasUnsavedEdits(false);
      setNotice(
        `Đã lưu và đồng bộ lịch 4 khay thuốc xuống thiết bị ${DEFAULT_DEVICE_ID} qua Firebase.`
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
    if (!canEditSchedule) return;
    setResetting(true);
    try {
      setHasUnsavedEdits(false);
      await onResetDoses();
      setNotice('Đã đặt lại cả 4 khay thuốc về trạng thái "Chờ đến giờ" cho ngày mới.');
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

  const getIrDetectedForTray = (trayNumber: 1 | 2 | 3 | 4): boolean => {
    if (!irSensors) return false;
    if (trayNumber === 1) return irSensors.tray1_detected;
    if (trayNumber === 2) return irSensors.tray2_detected;
    if (trayNumber === 3) return irSensors.tray3_detected;
    return irSensors.tray4_detected;
  };

  return (
    <section
      id="quan-ly-thuoc"
      aria-label="Quản lý 4 khay thuốc thông minh"
      className="max-w-7xl mx-auto px-4 sm:px-6 py-10 flex flex-col gap-6"
    >
      {/* Header & Controls */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-[0.9rem] font-bold text-[#0D9488] flex items-center gap-1.5">
            <Pill className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>
              4 Khay thuốc ({DEFAULT_DEVICE_ID}) · Tách biệt Đã phát (IR) và Đã xác nhận uống
            </span>
          </p>
          <h2 className="text-[1.75rem] sm:text-[1.85rem] font-extrabold tracking-tight">
            Quản Lý Thuốc ({confirmedCount}/{totalCount} đã xác nhận uống · {dispensedWaitingCount} chờ xác nhận)
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => void handleSaveAll()}
            disabled={saving || !canEditSchedule}
            className="min-h-[46px] px-4 py-2 rounded-xl bg-[#0D9488] hover:bg-[#0F766E] disabled:opacity-50 text-white font-bold text-[0.92rem] flex items-center gap-2 shadow-sm whitespace-nowrap"
          >
            <Save className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>{saving ? 'Đang đồng bộ...' : 'Lưu & Đồng bộ lịch thuốc'}</span>
          </button>

          <button
            type="button"
            onClick={() => void handleReset()}
            disabled={resetting || !canEditSchedule}
            className={`min-h-[46px] px-4 py-2 rounded-xl border text-[0.9rem] font-bold flex items-center gap-1.5 whitespace-nowrap disabled:opacity-50 ${
              darkMode
                ? 'bg-slate-800 border-slate-600 text-slate-200 hover:bg-slate-700'
                : 'bg-slate-100 border-slate-200 text-[#334155] hover:bg-slate-200'
            }`}
          >
            <RotateCcw className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>{resetting ? 'Đang đặt lại...' : 'Đặt lại ngày mới'}</span>
          </button>
        </div>
      </div>

      {/* RBAC Notice for Viewing/Confirming Only */}
      {!canEditSchedule && (
        <div className="rounded-2xl border border-amber-300 bg-[#FFFBEB] dark:bg-amber-950/40 dark:border-amber-800 px-5 py-3.5 text-[#92400E] dark:text-amber-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 text-[0.94rem] font-bold">
            <Lock className="w-5 h-5 shrink-0" aria-hidden="true" />
            <span>
              Chế độ hiện tại cho phép <strong>Xem lịch &amp; Bấm xác nhận đã uống thuốc</strong>. Để thêm hoặc sửa lịch thuốc, vui lòng đăng nhập tài khoản Người chăm sóc hoặc Quản trị viên.
            </span>
          </div>
          {onOpenAuth && (
            <button
              type="button"
              onClick={onOpenAuth}
              className="min-h-[42px] px-4 py-1.5 rounded-xl bg-[#0D9488] text-white font-bold text-[0.88rem] whitespace-nowrap"
            >
              Đăng nhập Người chăm sóc / Admin
            </button>
          )}
        </div>
      )}

      {/* Clear 7-State Medication Lifecycle Explanation */}
      <div
        className={`rounded-2xl border p-4 grid grid-cols-1 md:grid-cols-3 gap-3 text-[0.9rem] ${
          darkMode
            ? 'bg-slate-900 border-slate-700 text-slate-200'
            : 'bg-[#F0FDFA] border-teal-200 text-[#134E4A]'
        }`}
      >
        <div className="flex items-start gap-2.5">
          <Clock className="w-5 h-5 text-[#0D9488] shrink-0 mt-0.5" aria-hidden="true" />
          <span>
            <strong>Chờ → Đến giờ → Đang đẩy khay:</strong> Tới giờ hẹn, Servo quay đẩy khay ra, bật đèn và loa nhắc.
          </span>
        </div>
        <div className="flex items-start gap-2.5">
          <Lightbulb className="w-5 h-5 text-[#D97706] shrink-0 mt-0.5" aria-hidden="true" />
          <span>
            <strong>Đã phát (IR):</strong> Cảm biến hồng ngoại xác nhận thuốc đã rời khay ở mức phần cứng — <em>chưa tự kết luận đã uống</em>.
          </span>
        </div>
        <div className="flex items-start gap-2.5">
          <Radio className="w-5 h-5 text-[#0056B3] shrink-0 mt-0.5" aria-hidden="true" />
          <span>
            <strong>Đã xác nhận uống vs Bỏ lỡ:</strong> Chỉ hoàn tất khi bấm nút xác nhận uống. Quá giờ chưa xác nhận sẽ chuyển <em>Đã quá giờ</em>.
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
          className="rounded-2xl bg-[#FFFBEB] border-2 border-[#D97706] px-5 py-4 text-[#92400E] flex items-center gap-3 font-extrabold text-[1rem] shadow-sm"
        >
          <BellRing className="w-5 h-5 text-[#DC2626] shrink-0" aria-hidden="true" />
          <span>
            Đang có {activeAlarmCount} khay đã đẩy ra (đèn LED &amp; loa đang nhắc) — chờ lấy thuốc khỏi khay và xác nhận đã uống.
          </span>
        </div>
      )}

      {/* 4 Tray Panels (Khay 1: Sáng, Khay 2: Trưa, Khay 3: Chiều, Khay 4: Tối) */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {DAY_PERIODS.map((period) => {
          const trayNumber = getTrayNumberForPeriod(period);
          const packs = grouped[period];
          const irDetected = getIrDetectedForTray(trayNumber);

          return (
            <section
              key={period}
              aria-label={`Khay ${trayNumber}: ${period}`}
              className={`rounded-[24px] border p-5 sm:p-6 shadow-sm flex flex-col gap-4 ${cardSurface}`}
            >
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200/70 pb-3">
                <div className="flex flex-wrap items-center gap-2.5">
                  <span className="px-3 py-1 rounded-xl bg-[#0D9488] text-white font-extrabold text-[0.92rem]">
                    Khay {trayNumber}: {period}
                  </span>
                  <span
                    className={`text-[0.82rem] font-bold flex items-center gap-1 ${
                      irDetected
                        ? 'text-[#0D9488]'
                        : darkMode
                          ? 'text-slate-400'
                          : 'text-[#475569]'
                    }`}
                  >
                    <Radio className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span>
                      {irDetected
                        ? 'Cảm biến IR: Đã phát hiện lấy khỏi khay'
                        : 'Cảm biến IR: Chưa kích hoạt'}
                    </span>
                  </span>
                </div>

                {canEditSchedule && (
                  <button
                    type="button"
                    onClick={() => handleAddPackInPeriod(period)}
                    className="min-h-[40px] px-3 py-1.5 rounded-xl bg-[#EFF6FF] hover:bg-[#DBEAFE] border border-[#0284C7]/30 text-[#0056B3] font-bold text-[0.84rem] flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <Plus className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>Thêm lịch</span>
                  </button>
                )}
              </div>

              <div className="flex flex-col gap-4">
                {packs.map((dose, idx) => {
                  const isBusy = busyId === dose.id;
                  const canDelete = canEditSchedule && packs.length > 1;
                  const stateMeta = getDispenseStateMeta(dose);

                  const toneBadgeClass =
                    stateMeta.tone === 'green'
                      ? 'bg-[#16A34A] text-white'
                      : stateMeta.tone === 'red'
                        ? 'bg-[#DC2626] text-white'
                        : stateMeta.tone === 'orange'
                          ? 'bg-[#C2410C] text-white'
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
                      className={`rounded-2xl border-2 p-4 flex flex-col gap-3 transition-colors ${
                        stateMeta.state === 'DISPENSE_FAILED'
                          ? 'bg-[#FEF2F2] border-[#DC2626] text-[#0F172A]'
                          : stateMeta.state === 'MISSED'
                            ? 'bg-[#FFF7ED] border-[#EA580C] text-[#0F172A]'
                            : stateMeta.state === 'DISPENSED' ||
                                stateMeta.state === 'DISPENSING' ||
                                dose.alarmActive
                              ? 'bg-[#FFFBEB] border-[#D97706] text-[#0F172A]'
                              : stateMeta.state === 'USER_CONFIRMED'
                                ? darkMode
                                  ? 'bg-[#052E16]/40 border-[#16A34A]/50'
                                  : 'bg-[#F0FDF4] border-[#16A34A]/40'
                                : subCardSurface
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <span className="font-extrabold text-[0.98rem] text-[#0056B3] dark:text-sky-300">
                            Cữ #{idx + 1} · Khay {trayNumber} ({period})
                          </span>
                          <p className="text-[0.84rem] opacity-85 mt-0.5">
                            {stateMeta.description}
                          </p>
                        </div>

                        <div className="flex items-center gap-2">
                          <span
                            className={`px-3 py-1 rounded-lg text-[0.8rem] font-extrabold flex items-center gap-1.5 ${toneBadgeClass}`}
                          >
                            {stateMeta.state === 'USER_CONFIRMED' && (
                              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                            )}
                            {(stateMeta.state === 'DISPENSED' ||
                              stateMeta.state === 'DISPENSING') && (
                              <Volume2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                            )}
                            {(stateMeta.state === 'DISPENSE_FAILED' ||
                              stateMeta.state === 'MISSED') && (
                              <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                            )}
                            {stateMeta.state === 'MEDICINE_DUE' && (
                              <BellRing className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                            )}
                            {stateMeta.state === 'WAITING' && (
                              <Clock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                            )}
                            <span>{stateMeta.label}</span>
                          </span>
                          {canDelete && (
                            <button
                              type="button"
                              onClick={() => handleRemovePack(dose.id, period)}
                              aria-label={`Xóa lịch ${dose.medicineName}`}
                              className="min-w-[38px] min-h-[38px] rounded-lg border border-red-200 bg-white text-[#DC2626] hover:bg-red-50 flex items-center justify-center"
                            >
                              <Trash2 className="w-4 h-4" aria-hidden="true" />
                            </button>
                          )}
                        </div>
                      </div>

                      {/* Time & Quantity */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label
                            htmlFor={`time-${dose.id}`}
                            className="block text-[0.82rem] font-bold opacity-85 mb-1"
                          >
                            Giờ uống thuốc
                          </label>
                          <input
                            id={`time-${dose.id}`}
                            type="time"
                            disabled={!canEditSchedule}
                            value={dose.time}
                            onChange={(e) =>
                              updateDoseField(dose.id, 'time', e.target.value)
                            }
                            className={`w-full min-h-[44px] rounded-xl border px-3 text-[0.98rem] font-bold tabular-nums ${inputSurface}`}
                          />
                        </div>

                        <div>
                          <label
                            htmlFor={`qty-${dose.id}`}
                            className="block text-[0.82rem] font-bold opacity-85 mb-1"
                          >
                            Số lượng
                          </label>
                          <input
                            id={`qty-${dose.id}`}
                            type="text"
                            disabled={!canEditSchedule}
                            value={dose.quantity || '1 viên'}
                            onChange={(e) =>
                              updateDoseField(dose.id, 'quantity', e.target.value)
                            }
                            placeholder="VD: 1 viên"
                            className={`w-full min-h-[44px] rounded-xl border px-3 text-[0.95rem] font-semibold ${inputSurface}`}
                          />
                        </div>
                      </div>

                      <div>
                        <label
                          htmlFor={`med-${dose.id}`}
                          className="block text-[0.82rem] font-bold opacity-85 mb-1"
                        >
                          Tên thuốc / Nhóm thuốc
                        </label>
                        <input
                          id={`med-${dose.id}`}
                          type="text"
                          disabled={!canEditSchedule}
                          value={dose.medicineName}
                          onChange={(e) =>
                            updateDoseField(dose.id, 'medicineName', e.target.value)
                          }
                          placeholder="VD: Thuốc huyết áp + Bảo vệ dạ dày"
                          className={`w-full min-h-[44px] rounded-xl border px-3 text-[0.96rem] font-semibold ${inputSurface}`}
                        />
                      </div>

                      {/* Pre-meal Instructions */}
                      <div>
                        <label
                          htmlFor={`note-${dose.id}`}
                          className="block text-[0.82rem] font-extrabold text-[#B45309] dark:text-amber-300 mb-1"
                        >
                          Hướng dẫn trước khi uống:
                        </label>
                        <input
                          id={`note-${dose.id}`}
                          type="text"
                          disabled={!canEditSchedule}
                          value={dose.preMealNote}
                          onChange={(e) =>
                            updateDoseField(dose.id, 'preMealNote', e.target.value)
                          }
                          placeholder="Ví dụ: Cần ăn no trước khi uống thuốc này..."
                          className={`w-full min-h-[44px] rounded-xl border px-3 text-[0.94rem] ${inputSurface}`}
                        />
                        {canEditSchedule && (
                          <div className="flex flex-wrap gap-1.5 mt-1.5">
                            {PRE_MEAL_QUICK_NOTES.map((quick) => (
                              <button
                                key={quick}
                                type="button"
                                onClick={() =>
                                  updateDoseField(dose.id, 'preMealNote', quick)
                                }
                                className={`px-2.5 py-1 rounded-lg text-[0.78rem] font-semibold border transition-colors ${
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

                      {/* Hardware Dispense vs Explicit User Taken Confirmation */}
                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        {stateMeta.state === 'USER_CONFIRMED' ? (
                          <button
                            type="button"
                            disabled
                            aria-disabled="true"
                            className="min-h-[46px] flex-1 rounded-xl bg-[#16A34A] text-white px-4 py-2 font-bold text-[0.92rem] flex items-center justify-center gap-2 cursor-not-allowed opacity-95"
                          >
                            <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                            <span>
                              Đã xác nhận uống ({dose.takenAt || 'xong'})
                              {dose.irClearedAt ? ` · IR qua khay ${dose.irClearedAt}` : ''}
                            </span>
                            <Lock className="w-4 h-4 shrink-0" aria-hidden="true" />
                          </button>
                        ) : (
                          <>
                            {/* Explicit Confirm Taken button — the ONLY path to USER_CONFIRMED */}
                            <button
                              type="button"
                              onClick={() => void handleAction(dose.id, onTakeDose)}
                              disabled={isBusy}
                              className="min-h-[46px] flex-1 rounded-xl bg-[#16A34A] hover:bg-[#15803D] text-white px-4 py-2 font-extrabold text-[0.92rem] flex items-center justify-center gap-2 shadow-sm"
                            >
                              <CheckCircle2 className="w-5 h-5 shrink-0" aria-hidden="true" />
                              <span>
                                {isBusy ? 'Đang lưu...' : 'Xác nhận đã uống thuốc'}
                              </span>
                            </button>

                            {isAdmin &&
                              stateMeta.state !== 'DISPENSED' &&
                              stateMeta.state !== 'DISPENSING' && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    void handleAction(dose.id, onTriggerAlarm)
                                  }
                                  disabled={isBusy}
                                  className="min-h-[46px] rounded-xl bg-[#D97706] hover:bg-[#B45309] text-white px-3.5 py-2 font-bold text-[0.88rem] flex items-center justify-center gap-1.5"
                                >
                                  <BellRing className="w-4 h-4 shrink-0" aria-hidden="true" />
                                  <span>Đẩy khay</span>
                                </button>
                              )}

                            {isAdmin &&
                              (stateMeta.state === 'DISPENSED' ||
                                stateMeta.state === 'DISPENSING' ||
                                dose.alarmActive) && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      void handleAction(dose.id, onIrCleared)
                                    }
                                    disabled={isBusy}
                                    className="min-h-[46px] rounded-xl bg-[#0D9488] hover:bg-[#0F766E] text-white px-3 py-2 font-bold text-[0.86rem]"
                                  >
                                    Xác nhận IR lấy thuốc
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      void handleAction(dose.id, (id) =>
                                        onMarkDispenseFailed(
                                          id,
                                          'Cảm biến không thấy thuốc rời khay'
                                        )
                                      )
                                    }
                                    disabled={isBusy}
                                    className="min-h-[46px] rounded-xl bg-[#FEF2F2] border border-red-300 text-[#DC2626] hover:bg-red-100 px-3 py-2 font-bold text-[0.86rem]"
                                  >
                                    Báo phát thất bại
                                  </button>
                                </>
                              )}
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
            <span>Lịch sử cấp phát &amp; xác nhận uống thuốc</span>
          </h3>
          <span className="text-[0.84rem] font-bold opacity-75 tabular-nums">
            {dispenseHistory.length} sự kiện
          </span>
        </div>

        {dispenseHistory.length === 0 ? (
          <p className="text-[0.94rem] opacity-75 font-medium">
            Chưa có lịch sử cấp phát thuốc nào được ghi nhận.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-[0.9rem]">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-700 text-[0.8rem] uppercase opacity-75">
                  <th className="py-2.5 pr-4 font-extrabold">Thời gian</th>
                  <th className="py-2.5 pr-4 font-extrabold">Khay / Buổi</th>
                  <th className="py-2.5 pr-4 font-extrabold">Thuốc &amp; Số lượng</th>
                  <th className="py-2.5 pr-4 font-extrabold">Trạng thái</th>
                  <th className="py-2.5 font-extrabold">Chi tiết</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/60 dark:divide-slate-800">
                {dispenseHistory.slice(0, 15).map((row) => {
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
                    taken: row.state === 'USER_CONFIRMED',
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
              Lệnh gần nhất gửi tới {DEFAULT_DEVICE_ID}:{' '}
              {state.pendingEsp32Commands
                .slice(0, 3)
                .map((c) =>
                  c.type === 'STOP_ALARM'
                    ? `STOP_ALARM Khay #${c.trayNumber}`
                    : c.type === 'SET_FAN'
                      ? `SET_FAN (${c.fanMode}, Mức ${c.fanLevel})`
                      : `OPEN_TRAY Khay #${c.trayNumber} (${c.servoAngle}°)`
                )
                .join(' · ')}
            </span>
          </div>
        </div>
      )}
    </section>
  );
}
