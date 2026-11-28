import {
  BellRing,
  CheckCircle2,
  Clock,
  CloudOff,
  FolderHeart,
  HeartPulse,
  LogIn,
  LogOut,
  Moon,
  PhoneCall,
  RefreshCw,
  Sun,
  UserCheck,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import type {
  AppView,
  AuthUser,
  DeviceConnectionStatus,
  SosContact,
  SyncStatusState,
} from '../../types/health';
import { DEFAULT_DEVICE_ID, getRoleDisplayLabel } from '../../utils/telemetryModeLogic';

interface WebHeaderProps {
  activeView: AppView;
  onSelectView: (view: AppView) => void;
  onOpenCaregiverHub: () => void;
  user: AuthUser | null;
  primaryContact?: SosContact;
  darkMode: boolean;
  onToggleDarkMode: () => void;
  deviceStatus: DeviceConnectionStatus;
  esp32LastUpdatedDisplay: string;
  syncStatus: SyncStatusState;
  newAlertCount: number;
  onOpenAuth: () => void;
  onLogout: () => void;
  onOpenSos: () => void;
}

const WEEKDAYS_VI = [
  'Chủ nhật',
  'Thứ 2',
  'Thứ 3',
  'Thứ 4',
  'Thứ 5',
  'Thứ 6',
  'Thứ 7',
];

function formatLiveDateTime(now: Date): { time: string; date: string } {
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  const ss = String(now.getSeconds()).padStart(2, '0');
  const wd = WEEKDAYS_VI[now.getDay()] ?? 'Hôm nay';
  const dd = String(now.getDate()).padStart(2, '0');
  const mo = String(now.getMonth() + 1).padStart(2, '0');
  const yyyy = now.getFullYear();
  return {
    time: `${hh}:${mm}:${ss}`,
    date: `${wd}, ${dd}/${mo}/${yyyy}`,
  };
}

function HeaderLiveClock({ darkMode }: { darkMode: boolean }) {
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const { time, date } = formatLiveDateTime(now);

  return (
    <div
      className={`hidden xl:flex flex-col items-end px-3 py-1 rounded-xl border tabular-nums ${
        darkMode
          ? 'bg-slate-800 border-slate-700 text-slate-200'
          : 'bg-[#F8FAFC] border-slate-200 text-[#0F172A]'
      }`}
    >
      <span className="text-[0.88rem] font-extrabold leading-tight">{time}</span>
      <span className="text-[0.72rem] opacity-75 leading-tight">{date}</span>
    </div>
  );
}

export const PRIMARY_NAV_ITEMS: Array<{
  view: Extract<AppView, 'overview' | 'medications' | 'air' | 'alerts'>;
  label: string;
}> = [
  { view: 'overview', label: 'Tổng quan' },
  { view: 'medications', label: 'Quản lý thuốc' },
  { view: 'air', label: 'Giám sát không khí' },
  { view: 'alerts', label: 'Cảnh báo' },
];

export function WebHeader({
  activeView,
  onSelectView,
  onOpenCaregiverHub,
  user,
  primaryContact,
  darkMode,
  onToggleDarkMode,
  deviceStatus,
  esp32LastUpdatedDisplay,
  syncStatus,
  newAlertCount,
  onOpenAuth,
  onLogout,
  onOpenSos,
}: WebHeaderProps) {
  return (
    <div className="sticky top-0 z-40 print:hidden">
      {/* Top Clinical Info & Account Bar */}
      <div className="bg-[#134E4A] text-white text-[0.82rem] py-1.5 px-3 sm:px-6">
        <div className="max-w-7xl mx-auto flex items-center justify-between gap-3">
          <p className="font-semibold opacity-95 truncate">
            Thiết bị {DEFAULT_DEVICE_ID} · Chăm sóc sức khỏe thông minh cho người cao tuổi
          </p>

          <div className="flex items-center gap-3 sm:gap-4 shrink-0 font-semibold tabular-nums">
            {primaryContact && (
              <span className="hidden md:inline text-teal-100">
                Người thân ({primaryContact.name}): {primaryContact.phone}
              </span>
            )}
            <span className="hidden sm:inline text-teal-100">Cấp cứu: 115</span>

            {user ? (
              <div className="flex items-center gap-2">
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white/15 text-white text-[0.8rem] font-bold">
                  <UserCheck className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span className="max-w-[140px] truncate">{user.fullName}</span>
                  <span className="opacity-85 text-[0.74rem]">
                    ({user.role === 'admin' ? 'Admin' : getRoleDisplayLabel(user.role)})
                  </span>
                </span>
                <button
                  type="button"
                  onClick={onLogout}
                  aria-label="Đăng xuất tài khoản"
                  className="px-2.5 py-1 rounded-lg bg-white text-[#134E4A] hover:bg-teal-50 text-[0.8rem] font-extrabold flex items-center gap-1 transition-colors whitespace-nowrap"
                >
                  <LogOut className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>Đăng xuất</span>
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={onOpenAuth}
                className="px-3 py-1 rounded-lg bg-[#0D9488] hover:bg-[#14B8A6] border border-white/30 text-white text-[0.8rem] font-extrabold flex items-center gap-1.5 shadow-sm transition-colors whitespace-nowrap"
              >
                <LogIn className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>Đăng nhập / Đăng ký</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Main Header */}
      <header
        className={`backdrop-blur-md border-b transition-colors ${
          darkMode
            ? 'bg-slate-900/95 border-slate-700 text-white'
            : 'bg-white/95 border-slate-200/90 text-[#0F172A]'
        }`}
      >
        <div className="max-w-7xl mx-auto px-3 sm:px-6 py-2.5 flex flex-wrap items-center justify-between gap-2 sm:gap-4">
          <button
            type="button"
            onClick={() => onSelectView('overview')}
            className="flex items-center gap-2 sm:gap-3 text-left min-w-0 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#0D9488]/30 rounded-xl"
          >
            <span className="w-9 h-9 sm:w-11 sm:h-11 rounded-xl bg-[#0F766E] text-white flex items-center justify-center shadow-sm shrink-0">
              <HeartPulse className="w-5 h-5 sm:w-6 sm:h-6" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <span className="font-extrabold text-[0.98rem] sm:text-[1.15rem] tracking-tight whitespace-nowrap block">
                SMART HEALTHCARE
              </span>
              <p
                className={`text-[0.76rem] hidden md:block truncate ${
                  darkMode ? 'text-slate-300' : 'text-[#475569]'
                }`}
              >
                {user
                  ? `Tài khoản: ${getRoleDisplayLabel(user.role)}`
                  : 'Giao diện đơn giản cho người cao tuổi'}
              </p>
            </div>
          </button>

          <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0 ml-auto">
            <button
              type="button"
              onClick={onOpenCaregiverHub}
              aria-current={activeView === 'caregiver' ? 'page' : undefined}
              className={`min-h-[44px] px-2.5 sm:px-3 py-1.5 rounded-xl border text-[0.82rem] sm:text-[0.84rem] font-extrabold flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                activeView === 'caregiver'
                  ? 'bg-[#0F766E] border-[#0F766E] text-white'
                  : darkMode
                    ? 'bg-slate-800 border-slate-600 text-teal-300 hover:bg-slate-700'
                    : 'bg-[#F0FDFA] border-teal-200 text-[#0F766E] hover:bg-teal-100/70'
              }`}
            >
              <FolderHeart className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span className="hidden lg:inline">Chăm sóc &amp; Cài đặt</span>
              <span className="lg:hidden">Cài đặt</span>
            </button>

            <button
              type="button"
              onClick={onToggleDarkMode}
              aria-label={
                darkMode ? 'Chuyển sang giao diện Sáng' : 'Chuyển sang giao diện Tối'
              }
              className={`min-h-[44px] px-2.5 sm:px-3 py-1.5 rounded-xl border text-[0.84rem] font-bold flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                darkMode
                  ? 'bg-slate-800 border-slate-600 text-amber-300 hover:bg-slate-700'
                  : 'bg-[#F8FAFC] border-slate-200 text-[#334155] hover:bg-slate-100'
              }`}
            >
              {darkMode ? (
                <>
                  <Sun className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span className="hidden xl:inline">Sáng</span>
                </>
              ) : (
                <>
                  <Moon className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span className="hidden xl:inline">Tối</span>
                </>
              )}
            </button>

            <HeaderLiveClock darkMode={darkMode} />

            {/* Prominent Elderly-Friendly SOS Button */}
            <button
              type="button"
              onClick={onOpenSos}
              aria-label="Cấp cứu SOS"
              className="min-h-[44px] sm:min-h-[46px] px-3 sm:px-5 py-2 rounded-xl bg-[#DC2626] hover:bg-[#B91C1C] text-white font-extrabold text-[0.88rem] sm:text-[0.98rem] shadow-md shadow-[#DC2626]/25 flex items-center gap-1.5 transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#DC2626]/40"
            >
              <PhoneCall className="w-4 h-4 sm:w-5 sm:h-5 shrink-0" aria-hidden="true" />
              <span className="sm:hidden">SOS</span>
              <span className="hidden sm:inline">Cấp cứu SOS</span>
            </button>
          </div>
        </div>

        {/* Real Hardware Connection Strip (No Simulation Toggle) */}
        <div
          className={`border-t px-3 sm:px-6 py-1.5 text-[0.8rem] ${
            deviceStatus === 'ONLINE'
              ? darkMode
                ? 'bg-slate-900 border-slate-800 text-slate-200'
                : 'bg-[#F0FDFA] border-teal-100 text-[#134E4A]'
              : deviceStatus === 'WAITING'
                ? darkMode
                  ? 'bg-slate-900 border-slate-800 text-slate-200'
                  : 'bg-[#F8FAFC] border-slate-200 text-[#334155]'
                : darkMode
                  ? 'bg-red-950/40 border-red-900/60 text-red-200'
                  : 'bg-[#FEF2F2] border-red-200 text-[#991B1B]'
          }`}
        >
          <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              {deviceStatus === 'ONLINE' ? (
                <span className="inline-flex items-center gap-1.5 font-extrabold text-[#15803D] dark:text-green-300">
                  <Wifi className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>{DEFAULT_DEVICE_ID} · ONLINE</span>
                </span>
              ) : deviceStatus === 'WAITING' ? (
                <span className="inline-flex items-center gap-1.5 font-extrabold text-[#0056B3] dark:text-sky-300">
                  <Clock className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>Đang chờ dữ liệu từ thiết bị {DEFAULT_DEVICE_ID}</span>
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 font-extrabold text-[#DC2626] dark:text-red-300">
                  <WifiOff className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>
                    {DEFAULT_DEVICE_ID} · OFFLINE (Cập nhật cuối: {esp32LastUpdatedDisplay})
                  </span>
                </span>
              )}
            </div>

            <span
              aria-live="polite"
              className="inline-flex items-center gap-1.5 font-semibold opacity-90"
            >
              {syncStatus.status === 'syncing' && (
                <RefreshCw className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              )}
              {syncStatus.status === 'synced' && (
                <CheckCircle2 className="w-3.5 h-3.5 text-[#16A34A] shrink-0" aria-hidden="true" />
              )}
              {syncStatus.status === 'error' && (
                <CloudOff className="w-3.5 h-3.5 text-[#DC2626] shrink-0" aria-hidden="true" />
              )}
              <span>{syncStatus.message}</span>
            </span>
          </div>
        </div>

        {/* Simplified 4-Tab Primary Navigation */}
        <nav
          aria-label="Điều hướng chính 4 mục"
          className={`border-t px-3 sm:px-6 py-2 ${
            darkMode
              ? 'bg-slate-900 border-slate-800'
              : 'bg-[#F8FAFC] border-slate-200/80'
          }`}
        >
          <div className="max-w-7xl mx-auto grid grid-cols-2 sm:flex sm:items-center gap-2">
            {PRIMARY_NAV_ITEMS.map((item) => {
              const isActive = activeView === item.view;
              const isAlerts = item.view === 'alerts';
              return (
                <button
                  key={item.view}
                  type="button"
                  onClick={() => onSelectView(item.view)}
                  aria-current={isActive ? 'page' : undefined}
                  className={`min-h-[44px] px-3 sm:px-4 py-2 rounded-xl text-[0.88rem] sm:text-[0.94rem] font-extrabold transition-colors flex items-center justify-center sm:justify-start gap-1.5 sm:gap-2 text-center ${
                    isActive
                      ? 'bg-[#0D9488] text-white shadow-sm'
                      : darkMode
                        ? 'text-slate-200 hover:bg-slate-800 hover:text-teal-300'
                        : 'text-[#1E293B] hover:bg-[#F0FDFA] hover:text-[#0F766E]'
                  }`}
                >
                  {isAlerts && (
                    <BellRing className="w-4 h-4 shrink-0" aria-hidden="true" />
                  )}
                  <span className="truncate">{item.label}</span>
                  {isAlerts && newAlertCount > 0 && (
                    <span
                      className={`px-2 py-0.5 rounded-full text-[0.76rem] font-extrabold tabular-nums shrink-0 ${
                        isActive
                          ? 'bg-white text-[#0D9488]'
                          : 'bg-[#DC2626] text-white'
                      }`}
                    >
                      {newAlertCount}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </nav>
      </header>
    </div>
  );
}
