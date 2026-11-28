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
  UserRole,
} from '../../types/health';
import {
  ALERT_CATEGORY_LABELS,
  canPerformAdminAction,
} from '../../utils/telemetryModeLogic';

interface WebAlertCenterSectionProps {
  darkMode: boolean;
  alerts: AlertCenterItem[];
  userRole?: UserRole | null;
  onUpdateAlertStatus: (id: string, status: AlertStatus) => void;
}

const ALL_CATEGORIES: AlertCategory[] = [
  'med_due',
  'med_failed',
  'esp32_offline',
  'env_abnormal',
  'sensor_error',
  'manual_sos',
];

export function WebAlertCenterSection({
  darkMode,
  alerts,
  userRole,
  onUpdateAlertStatus,
}: WebAlertCenterSectionProps) {
  const [categoryFilter, setCategoryFilter] = useState<AlertCategory | 'all'>('all');
  const [statusFilter, setStatusFilter] = useState<AlertStatus | 'all'>('all');

  const isAdmin = canPerformAdminAction(userRole);

  const visibleAlerts = alerts.filter((item) => {
    if (categoryFilter !== 'all' && item.category !== categoryFilter) return false;
    if (statusFilter !== 'all' && item.status !== statusFilter) return false;
    return true;
  });

  const unresolvedCount = alerts.filter((a) => a.status !== 'resolved').length;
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
      aria-label="Trung tâm cảnh báo"
      className="max-w-7xl mx-auto px-4 sm:px-6 py-10 flex flex-col gap-6"
    >
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-[0.9rem] font-bold text-[#0D9488] flex items-center gap-1.5">
            <BellRing className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Theo dõi 6 nhóm cảnh báo an toàn từ phần cứng &amp; lịch uống thuốc</span>
          </p>
          <h2 className="text-[1.85rem] font-extrabold tracking-tight">
            Trung Tâm Cảnh Báo ({unresolvedCount} chưa xử lý)
          </h2>
        </div>

        {/* Filters */}
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center gap-1.5 text-[0.88rem] font-bold opacity-80">
            <Filter className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Lọc:</span>
          </div>
          <select
            aria-label="Lọc theo loại cảnh báo"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value as AlertCategory | 'all')}
            className={`min-h-[44px] rounded-xl border px-3 text-[0.9rem] font-bold ${selectSurface}`}
          >
            <option value="all">Tất cả 6 nhóm cảnh báo</option>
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
            className={`min-h-[44px] rounded-xl border px-3 text-[0.9rem] font-bold ${selectSurface}`}
          >
            <option value="all">Mọi trạng thái</option>
            <option value="new">Chưa xử lý (Mới)</option>
            <option value="acknowledged">Đã xem</option>
            <option value="resolved">Đã xử lý</option>
          </select>
        </div>
      </div>

      {/* Category Summary Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        {ALL_CATEGORIES.map((cat) => {
          const Icon = getCategoryIcon(cat);
          const count = alerts.filter(
            (a) => a.category === cat && a.status !== 'resolved'
          ).length;
          const active = categoryFilter === cat;
          return (
            <button
              key={cat}
              type="button"
              onClick={() => setCategoryFilter(active ? 'all' : cat)}
              className={`min-h-[82px] rounded-2xl border p-3.5 text-left transition-colors ${
                active
                  ? 'border-[#0D9488] bg-[#F0FDFA] dark:bg-teal-950/50 text-[#0F766E] dark:text-teal-200'
                  : cardSurface
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <Icon className="w-4 h-4 text-[#0D9488] shrink-0" aria-hidden="true" />
                <span className="text-[1.15rem] font-extrabold tabular-nums">{count}</span>
              </div>
              <p className="text-[0.84rem] font-bold mt-1.5 leading-snug">
                {ALERT_CATEGORY_LABELS[cat]}
              </p>
            </button>
          );
        })}
      </div>

      {/* Alert List */}
      <div className="flex flex-col gap-3">
        {visibleAlerts.length === 0 ? (
          <div className={`rounded-2xl border p-8 text-center ${cardSurface}`}>
            <Info className="w-8 h-8 mx-auto text-[#0D9488] mb-2" aria-hidden="true" />
            <p className="text-[1.04rem] font-bold">
              Chưa ghi nhận cảnh báo nào khớp bộ lọc hiện tại.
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

            const severityText =
              item.severity === 'critical'
                ? 'Khẩn cấp'
                : item.severity === 'warning'
                  ? 'Cảnh báo'
                  : 'Thông tin';

            const statusText =
              item.status === 'resolved'
                ? `Đã xử lý${item.resolvedAt ? ` (${item.resolvedAt})` : ''}`
                : item.status === 'acknowledged'
                  ? 'Chưa xử lý (Đã xem)'
                  : 'Chưa xử lý';

            return (
              <article
                key={item.id}
                className={`rounded-2xl border p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${sevStyles}`}
              >
                <div className="flex items-start gap-3.5 min-w-0">
                  <span className="w-11 h-11 rounded-xl bg-white/85 dark:bg-slate-800 flex items-center justify-center shrink-0 mt-0.5">
                    {item.severity === 'critical' ? (
                      <AlertCircle className="w-5 h-5 text-[#DC2626]" aria-hidden="true" />
                    ) : item.severity === 'warning' ? (
                      <Icon className="w-5 h-5 text-[#D97706]" aria-hidden="true" />
                    ) : (
                      <Icon className="w-5 h-5 text-[#0D9488]" aria-hidden="true" />
                    )}
                  </span>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-[0.8rem] font-extrabold uppercase tracking-wide opacity-90">
                      <span>{item.categoryLabel}</span>
                      <span>·</span>
                      <span>Mức độ: {severityText}</span>
                      <span>·</span>
                      <span className="tabular-nums">
                        {item.timestamp} ({item.dateKey})
                      </span>
                      <span>·</span>
                      <span>{statusText}</span>
                    </div>
                    <h3 className="text-[1.08rem] font-extrabold mt-0.5">{item.title}</h3>
                    <p className="text-[0.94rem] mt-1 leading-snug opacity-95">{item.message}</p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {item.status === 'new' && (
                    <button
                      type="button"
                      onClick={() => onUpdateAlertStatus(item.id, 'acknowledged')}
                      className="min-h-[44px] px-3.5 py-2 rounded-xl bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-600 text-[#0F172A] dark:text-white font-bold text-[0.86rem] flex items-center gap-1.5 whitespace-nowrap"
                    >
                      <Check className="w-4 h-4 shrink-0" aria-hidden="true" />
                      <span>Đã xem</span>
                    </button>
                  )}
                  {item.status !== 'resolved' && (
                    <button
                      type="button"
                      onClick={() => onUpdateAlertStatus(item.id, 'resolved')}
                      className="min-h-[44px] px-4 py-2 rounded-xl bg-[#16A34A] hover:bg-[#15803D] text-white font-bold text-[0.86rem] flex items-center gap-1.5 whitespace-nowrap"
                    >
                      <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                      <span>Đánh dấu đã xử lý</span>
                    </button>
                  )}
                  {item.status === 'resolved' && (
                    <span className="inline-flex items-center gap-1.5 text-[0.86rem] font-bold text-[#15803D] dark:text-green-300 px-2">
                      <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                      <span>{isAdmin ? 'Đã hoàn tất' : 'Đã xử lý'}</span>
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
