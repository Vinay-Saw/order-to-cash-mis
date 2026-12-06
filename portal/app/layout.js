import "./globals.css";

export const metadata = {
  title: "Ascend Lifts — Order-to-Cash Portal (demo)",
  description: "Portfolio demo: quotes → orders → milestone invoices → payments on live Postgres. All data is synthetic.",
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
