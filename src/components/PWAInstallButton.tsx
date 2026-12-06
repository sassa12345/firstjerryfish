import React, { useState } from 'react';
import { Download } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  variant?: 'toolbar' | 'drawer';
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({ variant = 'toolbar' }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  if (variant === 'toolbar') {
    if (!isInstallable && !isIOS) {
      return null;
    }

    return (
      <>
        <button
          type="button"
          onClick={() => {
            if (isInstallable) {
              void install();
            } else {
              setShowGuide(true);
            }
          }}
          className="min-h-[44px] px-2.5 py-2 rounded-lg text-xs font-medium text-[#7ff6ff] hover:bg-[#38f2ff]/12 active:scale-[0.97] transition-all flex items-center gap-1.5 whitespace-nowrap shrink-0"
          aria-label="アプリとしてインストール"
        >
          <Download className="w-4 h-4" />
          <span className="hidden sm:inline">アプリ化</span>
        </button>

        {showGuide && (
          <IOSInstallGuideModal onClose={() => setShowGuide(false)} />
        )}
      </>
    );
  }

  return (
    <section className="space-y-2.5 pt-2 border-t border-white/8">
      <h3 className="text-xs font-medium text-[#8ab0ce]">アプリ化（PWAインストール）</h3>
      {isInstallable ? (
        <button
          type="button"
          onClick={() => void install()}
          className="min-h-[44px] w-full px-3 py-2 rounded-lg bg-[#0b233b] border border-[#38f2ff]/35 text-xs font-medium text-[#9cf4ff] hover:bg-[#103052] flex items-center justify-center gap-2 transition-colors"
        >
          <Download className="w-4 h-4" />
          <span>ホーム画面にインストール</span>
        </button>
      ) : isIOS ? (
        <>
          <button
            type="button"
            onClick={() => setShowGuide(true)}
            className="min-h-[44px] w-full px-3 py-2 rounded-lg bg-[#071424] border border-[#38f2ff]/25 text-xs font-medium text-[#9cf4ff] hover:bg-[#0c2038] flex items-center justify-center gap-2 transition-colors"
          >
            <Download className="w-4 h-4" />
            <span>iPad / iPhone のホーム画面に追加</span>
          </button>
          {showGuide && <IOSInstallGuideModal onClose={() => setShowGuide(false)} />}
        </>
      ) : (
        <p className="text-xs text-[#6f93b0] leading-relaxed">
          ブラウザのアドレスバー右端またはメニューの「ホーム画面に追加 / アプリをインストール」から全画面アプリとして常時表示できます（HTTPS接続または localhost で有効になります）。
        </p>
      )}
    </section>
  );
};

const IOSInstallGuideModal: React.FC<{ onClose: () => void }> = ({ onClose }) => (
  <div
    className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#01040b]/70 backdrop-blur-xs"
    onClick={onClose}
  >
    <div
      className="w-full max-w-sm rounded-xl bg-[#05101f]/95 border border-[#38f2ff]/25 p-5 text-[#dcecf8] shadow-2xl space-y-3"
      onClick={(e) => e.stopPropagation()}
      role="dialog"
      aria-modal="true"
      aria-label="ホーム画面への追加手順"
    >
      <h3 className="text-sm font-semibold text-[#eef8ff]">iPad / iPhone にインストール</h3>
      <ol className="space-y-1.5 text-xs text-[#a3c2db] leading-relaxed list-decimal list-inside">
        <li>Safari のツールバーにある「共有」ボタンを押します。</li>
        <li>メニューを下へスクロールし、「ホーム画面に追加」を選択します。</li>
        <li>追加後、ホーム画面のアイコンからアドレスバーなしの全画面で起動できます。</li>
      </ol>
      <button
        type="button"
        onClick={onClose}
        className="min-h-[42px] w-full px-3 py-2 rounded-lg bg-[#0d2842] border border-[#38f2ff]/35 text-xs font-medium text-[#9cf4ff] hover:bg-[#133557] transition-colors"
      >
        閉じる
      </button>
    </div>
  </div>
);
