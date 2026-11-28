import {
  HeartPulse,
  PhoneCall,
  Pill,
  Wind,
} from 'lucide-react';
import { useState } from 'react';
import heroSeniorCareImg from '../../assets/images/hero_senior_care_1794787691811.jpg';
import type {
  AdminHardwareConfig,
  AlertCenterItem,
  AppView,
  AutoPurifierStatus,
  DeviceConnectionStatus,
  EnvironmentReading,
  MedicationDose,
} from '../../types/health';
import { WebOverviewDashboard } from './WebOverviewDashboard';

interface WebHeroSectionProps {
  darkMode: boolean;
  pendingCount: number;
  deviceStatus: DeviceConnectionStatus;
  esp32LastUpdatedDisplay: string;
  esp32Reason: string;
  environment: EnvironmentReading;
  purifier: AutoPurifierStatus;
  doses: MedicationDose[];
  alerts: AlertCenterItem[];
  adminHardwareConfig?: AdminHardwareConfig;
  onSelectView: (view: AppView) => void;
  onOpenSos: () => void;
}

export function WebHeroSection({
  darkMode,
  pendingCount,
  deviceStatus,
  esp32LastUpdatedDisplay,
  esp32Reason,
  environment,
  purifier,
  doses,
  alerts,
  adminHardwareConfig,
  onSelectView,
  onOpenSos,
}: WebHeroSectionProps) {
  const [imgFailed, setImgFailed] = useState(false);

  return (
    <div className="flex flex-col">
      {/* Calm, Uncluttered Welcome Banner */}
      <section
        aria-label="Trang tổng quan SMART HEALTHCARE"
        className={`relative overflow-hidden border-b transition-colors ${
          darkMode
            ? 'bg-gradient-to-br from-slate-900 via-slate-900 to-[#134E4A]/40 border-slate-800 text-white'
            : 'bg-gradient-to-br from-[#F0FDFA] via-white to-[#CCFBF1]/60 border-teal-100 text-[#0F172A]'
        }`}
      >
        <div
          aria-hidden="true"
          className="hidden lg:block absolute top-0 right-0 bottom-0 w-[44%] bg-gradient-to-br from-[#0F766E] to-[#134E4A]"
          style={{ clipPath: 'polygon(14% 0, 100% 0, 100% 100%, 0% 100%)' }}
        />

        <div className="relative max-w-7xl mx-auto px-4 sm:px-6 py-8 lg:py-10">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
            <div className="lg:col-span-6 flex flex-col gap-4">
              <h1
                className="font-extrabold leading-[1.15] tracking-tight"
                style={{
                  fontSize: 'clamp(1.75rem, 3vw, 2.55rem)',
                  textWrap: 'balance',
                }}
              >
                Chăm sóc sức khỏe thông minh cho người cao tuổi theo thời gian thực
              </h1>

              <p
                className={`text-[1.04rem] leading-relaxed max-w-[52ch] ${
                  darkMode ? 'text-slate-300' : 'text-[#334155]'
                }`}
              >
                Theo dõi nhiệt độ, độ ẩm, chất lượng không khí phòng, nhắc 4 khay thuốc
                tự động và gọi khẩn cấp SOS chỉ với một chạm.
              </p>

              <div className="flex flex-wrap items-center gap-3 pt-1">
                <button
                  type="button"
                  onClick={() => onSelectView('medications')}
                  className="min-h-[52px] px-5 py-3 rounded-2xl bg-[#0D9488] hover:bg-[#0F766E] text-white font-extrabold text-[1rem] shadow-md shadow-[#0D9488]/20 flex items-center gap-2 transition-colors whitespace-nowrap"
                >
                  <Pill className="w-5 h-5 shrink-0" aria-hidden="true" />
                  <span className="tabular-nums">
                    {pendingCount > 0
                      ? `Quản lý thuốc (Còn ${pendingCount} cữ)`
                      : 'Đã uống đủ thuốc hôm nay'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => onSelectView('air')}
                  className={`min-h-[52px] px-5 py-3 rounded-2xl font-bold text-[1rem] border-2 flex items-center gap-2 transition-colors whitespace-nowrap ${
                    darkMode
                      ? 'bg-slate-800 border-[#2DD4BF] text-[#2DD4BF] hover:bg-slate-700'
                      : 'bg-white border-[#0D9488] text-[#0F766E] hover:bg-[#F0FDFA]'
                  }`}
                >
                  <Wind className="w-5 h-5 shrink-0" aria-hidden="true" />
                  <span>Giám sát không khí</span>
                </button>

                <button
                  type="button"
                  onClick={onOpenSos}
                  className="min-h-[52px] px-5 py-3 rounded-2xl bg-[#DC2626] hover:bg-[#B91C1C] text-white font-extrabold text-[1rem] flex items-center gap-2 transition-colors whitespace-nowrap"
                >
                  <PhoneCall className="w-5 h-5 shrink-0" aria-hidden="true" />
                  <span>Cấp cứu SOS</span>
                </button>
              </div>
            </div>

            <div className="lg:col-span-6">
              <div className="relative rounded-[24px] overflow-hidden shadow-xl border-4 border-white bg-[#0F766E] aspect-[16/10]">
                {!imgFailed ? (
                  <img
                    src={heroSeniorCareImg}
                    alt="Bác sĩ tư vấn chăm sóc sức khỏe cùng người cao tuổi"
                    onError={() => setImgFailed(true)}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full bg-gradient-to-br from-[#0D9488] to-[#134E4A] flex flex-col items-center justify-center text-white p-8 text-center gap-3">
                    <HeartPulse className="w-16 h-16 opacity-90" aria-hidden="true" />
                    <p className="text-[1.25rem] font-bold">
                      Hệ thống chăm sóc sức khỏe thông minh cho người cao tuổi
                    </p>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Clean Overview Dashboard */}
      <WebOverviewDashboard
        darkMode={darkMode}
        deviceStatus={deviceStatus}
        esp32LastUpdatedDisplay={esp32LastUpdatedDisplay}
        esp32Reason={esp32Reason}
        environment={environment}
        purifier={purifier}
        doses={doses}
        alerts={alerts}
        adminHardwareConfig={adminHardwareConfig}
        onSelectView={onSelectView}
      />
    </div>
  );
}
