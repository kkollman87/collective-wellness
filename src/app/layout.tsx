import type { Metadata } from "next";
import "./globals.css";
import SiteHeader from "./ui/site-header";
import { AuthProvider } from "../lib/auth-provider";
import { QuestionnaireProvider } from "../lib/questionnaire-provider";
import BottomNavigation from "./ui/bottom-navigation";
import { NativeBridgeProvider } from "../lib/native";

export const metadata: Metadata = {
  title: "Collective Wellness",
  description: "Movement, mindful recovery, healthy routines, and community in one place.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className="h-full antialiased"
    >
      <body className="min-h-full flex flex-col"><AuthProvider><QuestionnaireProvider><NativeBridgeProvider /><SiteHeader />{children}<BottomNavigation /><footer className="site-footer">© 2026 Collective Wellness <span>Made for the everyday.</span></footer></QuestionnaireProvider></AuthProvider></body>
    </html>
  );
}
