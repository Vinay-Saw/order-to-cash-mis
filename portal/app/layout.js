import "./globals.css";

export const metadata = {
  title: "Ascend Lifts — Order-to-Cash Portal (demo)",
  description: "Portfolio demo: quotes → orders → milestone invoices → payments on live Postgres. All data is synthetic.",
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        <link href="https://fonts.googleapis.com/css2?family=Open+Sans:wght@400;600;700&display=swap" rel="stylesheet" />
      </head>
      <body>{children}</body>
    </html>
  );
}
