import {
  AlertCircle,
  AlertTriangle,
  BellRing,
  Check,
  CheckCircle2,
  Cpu,
  Filter,
  Info,
  Pill,
  ShieldAlert,
  WifiOff,
} from 'lucide-react';
import { useState } from 'react';
import type {
  AlertCategory,
  AlertCenterItem,
  AlertStatus,
  DataMode,
  UserRole,
} from '../../types/health';
import {
  ALERT_CATEGORY_LABELS,
  canPerformAdminAction,
} from '../../utils/telemetryModeLogic';

interface WebAlertCenterSectionProps {
  darkMode: boolean;
  dataMode: DataMode;
  alerts: AlertCenterItem[];
  userRole?: UserRole | null;
  onUpdateAlertStatus: (id: string, status: AlertStatus) => void;
  onTriggerTestAlert?: (category: AlertCategory) => void;
}

const ALL_CATEGORIES: AlertCategory[] = [
  'med_due',
  'med_failed',
  'env_abnormal',
  'esp32_offline',
  'sensor_error',
  'manual_sos',
];

export function WebAlertCenterSection({
  darkMode,
  dataMode,
  alerts,
  userRole,
  onUpdateAlertStatus,
  onTriggerTestAlert,
}: WebAlertCenterSectionProps) {
  const [categoryFilter, setCategoryFilter] = useState<AlertCategory | 'all'>('all');
  const [statusFilter, setStatusFilter] = useState<AlertStatus | 'all'>('all');

  const isAdmin = canPerformAdminAction(userRole);

  const visibleAlerts = alerts.filter((item) => {
    if (categoryFilter !== 'all' && item.category !== categoryFilter) return false;
    if (statusFilter !== 'all' && item.status !== statusFilter) return false;
    return true;
  });

  const newCount = alerts.filter((a) => a.status === 'new').length;
  const cardSurface = darkMode
    ? 'bg-slate-900 border-slate-700 text-white'
    : 'bg-white border-slate-200 text-[#0F172A]';
  const selectSurface = darkMode
    ? 'bg-slate-800 border-slate-600 text-white'
    : 'bg-[#F8FAFC] border-slate-300 text-[#0F172A]';

  const getCategoryIcon = (category: AlertCategory) => {
    switch (category) {
      case 'med_due':
      case 'med_failed':
        return Pill;
      case 'esp32_offline':
        return WifiOff;
      case 'sensor_error':
        return Cpu;
      case 'manual_sos':
        return ShieldAlert;
      case 'env_abnormal':
      default:
        return AlertTriangle;
    }
  };

  return (
    <section
      id="trung-tam-canh-bao"
      aria-label="Trung tâm cảnh báo thông minh"
      className="max-w-7xl mx-auto px-4 sm:px-6 py-10 flex flex-col gap-6"
    >
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-[0.9rem] font-bold text-[#0D9488] flex items-center gap-1.5">
            <BellRing className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>
              6 nhóm cảnh báo thời gian thực · Chế độ {dataMode === 'REAL' ? 'REAL (ESP32)' : 'SIMULATION (Mô phỏng)'}
            </span>
          </p>
          <h2 className="text-[1.85rem] font-extrabold tracking-tight">
            Trung Tâm Cảnh Báo ({newCount} cảnh báo mới)
          </h2>
        </div>

        {/* Filters */}
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center gap-1.5 text-[0.86rem] font-bold opacity-80">
            <Filter className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Lọc:</span>
          </div>
          <select
            aria-label="Lọc theo loại cảnh báo"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value as AlertCategory | 'all')}
            className={`min-h-[42px] rounded-xl border px-3 text-[0.88rem] font-bold ${selectSurface}`}
          >
            <option value="all">Tất cả 6 loại cảnh báo</option>
            {ALL_CATEGORIES.map((cat) => (
              <option key={cat} value={cat}>
                {ALERT_CATEGORY_LABELS[cat]}
              </option>
            ))}
          </select>

          <select
            aria-label="Lọc theo trạng thái xử lý"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as AlertStatus | 'all')}
            className={`min-h-[42px] rounded-xl border px-3 text-[0.88rem] font-bold ${selectSurface}`}
          >
            <option value="all">Mọi trạng thái</option>
            <option value="new">Mới</option>
            <option value="acknowledged">Đã xem</option>
            <option value="resolved">Đã xử lý</option>
          </select>
        </div>
      </div>

      {/* Category Summary Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        {ALL_CATEGORIES.map((cat) => {
          const Icon = getCategoryIcon(cat);
          const count = alerts.filter((a) => a.category === cat && a.status !== 'resolved').length;
          const active = categoryFilter === cat;
          return (
            <button
              key={cat}
              type="button"
              onClick={() => setCategoryFilter(active ? 'all' : cat)}
              className={`rounded-2xl border p-3.5 text-left transition-all ${
                active
                  ? 'border-[#0D9488] bg-[#F0FDFA] dark:bg-teal-950/50 text-[#0F766E] dark:text-teal-200'
                  : cardSurface
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <Icon className="w-4 h-4 text-[#0D9488] shrink-0" aria-hidden="true" />
                <span className="text-[1.1rem] font-extrabold tabular-nums">{count}</span>
              </div>
              <p className="text-[0.82rem] font-bold mt-1.5 leading-snug">
                {ALERT_CATEGORY_LABELS[cat]}
              </p>
            </button>
          );
        })}
      </div>

      {/* Optional Demo Test Generator in SIMULATION Mode (Admin or Demo) */}
      {dataMode === 'SIMULATION' && onTriggerTestAlert && (
        <div className={`rounded-2xl border p-4 flex flex-wrap items-center justify-between gap-3 ${cardSurface}`}>
          <span className="text-[0.88rem] font-bold opacity-85">
            Tạo cảnh báo mô phỏng nhanh (chỉ ghi ở chế độ SIMULATION):
          </span>
          <div className="flex flex-wrap gap-2">
            {ALL_CATEGORIES.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => onTriggerTestAlert(cat)}
                className="min-h-[36px] px-3 py-1 rounded-xl border border-slate-300 dark:border-slate-600 text-[0.8rem] font-bold hover:border-[#0D9488] whitespace-nowrap"
              >
                + {ALERT_CATEGORY_LABELS[cat]}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Alert List */}
      <div className="flex flex-col gap-3">
        {visibleAlerts.length === 0 ? (
          <div className={`rounded-2xl border p-8 text-center ${cardSurface}`}>
            <Info className="w-8 h-8 mx-auto text-[#0D9488] mb-2" aria-hidden="true" />
            <p className="text-[1.02rem] font-bold">
              Không có cảnh báo nào khớp bộ lọc trong chế độ {dataMode}.
            </p>
          </div>
        ) : (
          visibleAlerts.map((item) => {
            const Icon = getCategoryIcon(item.category);
            const sevStyles =
              item.severity === 'critical'
                ? 'border-red-300 bg-[#FEF2F2] text-[#991B1B] dark:bg-red-950/35 dark:border-red-800 dark:text-red-200'
                : item.severity === 'warning'
                  ? 'border-amber-300 bg-[#FFFBEB] text-[#92400E] dark:bg-amber-950/35 dark:border-amber-800 dark:text-amber-200'
                  : cardSurface;

            return (
              <article
                key={item.id}
                className={`rounded-2xl border p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${sevStyles}`}
              >
                <div className="flex items-start gap-3.5 min-w-0">
                  <span className="w-10 h-10 rounded-xl bg-white/80 dark:bg-slate-800 flex items-center justify-center shrink-0 mt-0.5">
                    {item.severity === 'critical' ? (
                      <AlertCircle className="w-5 h-5 text-[#DC2626]" aria-hidden="true" />
                    ) : (
                      <Icon className="w-5 h-5 text-[#0D9488]" aria-hidden="true" />
                    )}
                  </span>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-[0.78rem] font-extrabold uppercase tracking-wide opacity-85">
                      <span>{item.categoryLabel}</span>
                      <span>·</span>
                      <span className="tabular-nums">{item.timestamp} ({item.dateKey})</span>
                      <span>·</span>
                      <span>{item.device_id}</span>
                      <span>·</span>
                      <span>
                        {item.status === 'new'
                          ? 'MỚI'
                          : item.status === 'acknowledged'
                            ? 'ĐÃ XEM'
                            : `ĐÃ XỬ LÝ${item.resolvedAt ? ` (${item.resolvedAt})` : ''}`}
                      </span>
                    </div>
                    <h3 className="text-[1.06rem] font-extrabold mt-0.5">{item.title}</h3>
                    <p className="text-[0.92rem] mt-1 leading-snug opacity-95">{item.message}</p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {item.status === 'new' && (
                    <button
                      type="button"
                      onClick={() => onUpdateAlertStatus(item.id, 'acknowledged')}
                      className="min-h-[40px] px-3.5 py-1.5 rounded-xl bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-600 text-[#0F172A] dark:text-white font-bold text-[0.84rem] flex items-center gap-1.5 whitespace-nowrap"
                    >
                      <Check className="w-4 h-4 shrink-0" aria-hidden="true" />
                      <span>Đã xem</span>
                    </button>
                  )}
                  {item.status !== 'resolved' && (
                    <button
                      type="button"
                      onClick={() => onUpdateAlertStatus(item.id, 'resolved')}
                      className="min-h-[40px] px-3.5 py-1.5 rounded-xl bg-[#16A34A] hover:bg-[#15803D] text-white font-bold text-[0.84rem] flex items-center gap-1.5 whitespace-nowrap"
                    >
                      <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                      <span>Đánh dấu đã xử lý</span>
                    </button>
                  )}
                  {item.status === 'resolved' && isAdmin && (
                    <span className="text-[0.82rem] font-bold text-[#15803D] dark:text-green-300 px-2">
                      Hoàn tất
                    </span>
                  )}
                </div>
              </article>
            );
          })
        )}
      </div>
    </section>
  );
}
