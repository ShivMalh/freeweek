import './globals.css';

export const metadata = {
  title: 'FreeWeek: AI Weekly Planner',
  description: 'Plan your week around your free time. Made for MIS325.',
};

export const viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: '#2F5D50',
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body>
        <div className="frame">
          {children}
          <footer className="site-footer">Made for MIS325 · FreeWeek</footer>
        </div>
      </body>
    </html>
  );
}
