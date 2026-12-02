import { AppAuthProvider } from "./auth-provider";
import type { Metadata } from "next";
import "./globals.css";
export const metadata: Metadata = {
  title: "JobNester AI — Your next chapter starts here",
  description:
    "Your personal workspace for a more intentional job search. Discover, match, apply, and grow.",
  icons: {
    icon: [{ url: "/icon.png", type: "image/png" }, { url: "/favicon-32.png", sizes: "32x32", type: "image/png" }],
    apple: [{ url: "/apple-icon.png", sizes: "180x180", type: "image/png" }],
  },
};
export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body>
        <AppAuthProvider>{children}</AppAuthProvider>
      </body>
    </html>
  );
}
