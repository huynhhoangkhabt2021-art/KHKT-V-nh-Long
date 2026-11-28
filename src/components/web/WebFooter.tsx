import { HeartPulse, PhoneCall } from 'lucide-react';
import type { AppView, CaregiverSubTab, SosContact } from '../../types/health';
import { DEFAULT_DEVICE_ID } from '../../utils/telemetryModeLogic';

interface WebFooterProps {
  primaryContact?: SosContact;
  onSelectView: (view: AppView) => void;
  onSelectCaregiverTab: (tab: CaregiverSubTab) => void;
}

export function WebFooter({
  primaryContact,
  onSelectView,
  onSelectCaregiverTab,
}: WebFooterProps) {
  return (
    <footer className="bg-[#0F172A] text-slate-300 border-t border-slate-800 print:hidden">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-10 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-8">
        <div className="flex flex-col gap-3">
          <div className="flex items-center gap-2.5 text-white font-extrabold text-[1.1rem]">
            <span className="w-9 h-9 rounded-xl bg-[#0D9488] text-white flex items-center justify-center">
              <HeartPulse className="w-5 h-5" aria-hidden="true" />
            </span>
            <span>SMART HEALTHCARE</span>
          </div>
          <p className="text-[0.9rem] text-slate-400 leading-relaxed">
            Thiết bị chăm sóc sức khỏe thông minh cho người cao tuổi theo thời gian thực · Mã thiết bị: {DEFAULT_DEVICE_ID}.
          </p>
        </div>

        <div>
          <h3 className="text-white font-bold text-[1rem] mb-3">Mục chính</h3>
          <ul className="flex flex-col gap-2 text-[0.92rem]">
            <li>
              <button
                type="button"
                onClick={() => onSelectView('overview')}
                className="hover:text-[#2DD4BF] transition-colors text-left"
              >
                Tổng quan
              </button>
            </li>
            <li>
              <button
                type="button"
                onClick={() => onSelectView('medications')}
                className="hover:text-[#2DD4BF] transition-colors text-left"
              >
                Quản lý thuốc (4 khay)
              </button>
            </li>
            <li>
              <button
                type="button"
                onClick={() => onSelectView('air')}
                className="hover:text-[#2DD4BF] transition-colors text-left"
              >
                Giám sát không khí
              </button>
            </li>
            <li>
              <button
                type="button"
                onClick={() => onSelectView('alerts')}
                className="hover:text-[#2DD4BF] transition-colors text-left"
              >
                Cảnh báo
              </button>
            </li>
          </ul>
        </div>

        <div>
          <h3 className="text-white font-bold text-[1rem] mb-3">Khu vực Người chăm sóc</h3>
          <ul className="flex flex-col gap-2 text-[0.92rem]">
            <li>
              <button
                type="button"
                onClick={() => onSelectCaregiverTab('health-record')}
                className="hover:text-[#2DD4BF] transition-colors text-left"
              >
                Hồ sơ sức khỏe &amp; Lịch sử
              </button>
            </li>
            <li>
              <button
                type="button"
                onClick={() => onSelectCaregiverTab('assistant')}
                className="hover:text-[#2DD4BF] transition-colors text-left"
              >
                Trợ lý sức khỏe
              </button>
            </li>
            <li>
              <button
                type="button"
                onClick={() => onSelectCaregiverTab('docs')}
                className="hover:text-[#2DD4BF] transition-colors text-left"
              >
                Tài liệu y tế chính thống
              </button>
            </li>
            <li>
              <button
                type="button"
                onClick={() => onSelectCaregiverTab('general-settings')}
                className="hover:text-[#2DD4BF] transition-colors text-left"
              >
                Cài đặt hệ thống
              </button>
            </li>
          </ul>
        </div>

        <div>
          <h3 className="text-white font-bold text-[1rem] mb-3">Hỗ trợ khẩn cấp</h3>
          <div className="flex flex-col gap-2.5 text-[0.92rem]">
            <p className="flex items-center gap-2 text-white font-bold">
              <PhoneCall className="w-4 h-4 text-[#EF4444] shrink-0" aria-hidden="true" />
              <span>Cấp cứu Quốc gia: 115</span>
            </p>
            {primaryContact ? (
              <p className="tabular-nums text-slate-300">
                {primaryContact.name} ({primaryContact.relationship}):{' '}
                <strong className="text-white">{primaryContact.phone}</strong>
              </p>
            ) : (
              <button
                type="button"
                onClick={() => onSelectView('sos')}
                className="text-teal-300 hover:text-teal-200 underline underline-offset-4 font-semibold text-left"
              >
                Thiết lập số điện thoại SOS →
              </button>
            )}
          </div>
        </div>
      </div>

      <div className="border-t border-slate-800 py-4 px-4 sm:px-6 text-center text-[0.84rem] text-slate-400">
        SMART HEALTHCARE · {DEFAULT_DEVICE_ID} · Hệ thống chăm sóc sức khỏe thông minh cho người cao tuổi theo thời gian thực
      </div>
    </footer>
  );
}
