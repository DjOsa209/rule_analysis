import type { Metadata } from 'next';
import { Inspector } from 'react-dev-inspector';
import './globals.css';

export const metadata: Metadata = {
  title: {
    default: '活动规则配置平台',
    template: '%s | 活动规则配置平台',
  },
  description:
    '智能解析电商大促活动规则，输出选品建议和后台配置。支持天猫、京东、美团、拼多多等平台。',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const isDev = process.env.COZE_PROJECT_ENV === 'DEV';

  return (
    <html lang="zh-CN" className="dark">
      <body className={`antialiased bg-[#0f1117] text-slate-200`}>
        {isDev && <Inspector />}
        {children}
      </body>
    </html>
  );
}
