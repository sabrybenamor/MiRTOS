import type { Metadata } from "next";
import { Archivo, IBM_Plex_Sans, JetBrains_Mono } from "next/font/google";
import "./globals.css";

/* names things */
const archivo = Archivo({
  subsets: ["latin"],
  weight: ["600", "700", "800"],
  variable: "--font-archivo",
  display: "swap",
});
/* explains things */
const plexSans = IBM_Plex_Sans({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  style: ["normal", "italic"],
  variable: "--font-plex-sans",
  display: "swap",
});
/* carries every number */
const jetbrains = JetBrains_Mono({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-mono",
  display: "swap",
});

export const metadata: Metadata = {
  title: "MiRTOS Switch Bench",
  description:
    "Step through a PendSV context switch on the NUCLEO-G474RE: watch each 32-bit word travel between the CPU registers, the two thread stacks and the TCBs.",
  openGraph: {
    title: "MiRTOS Switch Bench",
    description:
      "One PendSV context switch on a Cortex-M4, stepped word by word — registers, thread stacks, TCBs and the memory they live in.",
    type: "website",
  },
};

/* Stamp the saved theme before first paint so the page never flashes the wrong
   palette. "auto" stores nothing and lets prefers-color-scheme decide. */
const themeBoot = `(function(){try{var t=localStorage.getItem("mirtos-theme");if(t==="dark"||t==="light")document.documentElement.setAttribute("data-theme",t);}catch(e){}})();`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang="en"
      className={`${archivo.variable} ${plexSans.variable} ${jetbrains.variable}`}
      suppressHydrationWarning
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeBoot }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
