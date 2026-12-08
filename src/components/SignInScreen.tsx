import React from 'react';
import { FileSpreadsheet, FolderKanban, ShieldCheck, Sparkles, Terminal } from 'lucide-react';

interface SignInScreenProps {
  onSignIn: () => void;
  isLoggingIn: boolean;
  error: string | null;
}

export const SignInScreen: React.FC<SignInScreenProps> = ({
  onSignIn,
  isLoggingIn,
  error,
}) => {
  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      <header className="border-b border-slate-200 bg-white px-6 py-4 flex items-center justify-between gap-8">
        <span className="text-lg font-semibold tracking-tight text-slate-900 whitespace-nowrap shrink-0">
          GuardTrack
        </span>
        <nav className="hidden md:flex items-center gap-6 text-sm text-slate-600">
          <span className="whitespace-nowrap shrink-0">Google Sheets Sync</span>
          <span className="whitespace-nowrap shrink-0">Drive Photo Vault</span>
          <span className="whitespace-nowrap shrink-0">Apps Script</span>
          <span className="whitespace-nowrap shrink-0">AI Extraction</span>
        </nav>
        <button
          type="button"
          onClick={onSignIn}
          disabled={isLoggingIn}
          className="rounded-md bg-blue-700 px-4 py-2 text-xs font-medium text-white hover:bg-blue-800 disabled:opacity-60 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-blue-700"
        >
          {isLoggingIn ? 'Connecting...' : 'Connect Google Workspace'}
        </button>
      </header>

      <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col justify-center px-6 py-12">
        <div className="grid gap-10 lg:grid-cols-12 lg:items-center">
          <div className="lg:col-span-7 space-y-6">
            <p className="text-xs font-medium text-blue-700">
              Training Operations · Sheets · Drive · Apps Script · AI
            </p>
            <h1 className="text-3xl font-semibold tracking-tight text-slate-900 sm:text-4xl [text-wrap:balance]">
              Automate your guard training records directly on top of Google Sheets and Drive.
            </h1>
            <p className="max-w-xl text-base leading-relaxed text-slate-600">
              Connect your existing spreadsheet containing guards, clients, trainers, and topics.
              Upload or browse session photos in Google Drive, extract attendance sheets with AI,
              and generate ready-to-run Apps Script triggers.
            </p>

            <div className="pt-2 flex flex-wrap items-center gap-4">
              <button
                type="button"
                onClick={onSignIn}
                disabled={isLoggingIn}
                className="gsi-material-button"
              >
                <div className="gsi-material-button-content-wrapper">
                  <div className="gsi-material-button-icon">
                    <svg
                      version="1.1"
                      xmlns="http://www.w3.org/2000/svg"
                      viewBox="0 0 48 48"
                      style={{ display: 'block' }}
                    >
                      <path
                        fill="#EA4335"
                        d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                      />
                      <path
                        fill="#4285F4"
                        d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                      />
                      <path
                        fill="#FBBC05"
                        d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                      />
                      <path
                        fill="#34A853"
                        d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                      />
                      <path fill="none" d="M0 0h48v48H0z" />
                    </svg>
                  </div>
                  <span className="gsi-material-button-contents">
                    {isLoggingIn ? 'Signing in...' : 'Sign in with Google'}
                  </span>
                </div>
              </button>
              <span className="text-xs text-slate-500">
                Every write to Sheets or Drive asks for your confirmation first.
              </span>
            </div>

            {error && (
              <div className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
                {error}
              </div>
            )}
          </div>

          <div className="lg:col-span-5 rounded-lg border border-slate-200 bg-white divide-y divide-slate-200">
            <div className="p-5 flex items-start gap-3.5">
              <FileSpreadsheet className="h-5 w-5 text-blue-700 shrink-0 mt-0.5" />
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  Live Spreadsheet Mapping
                </h2>
                <p className="mt-1 text-xs leading-relaxed text-slate-600">
                  Connect your workbook and map your Guards, Clients, Trainers, Topics, and Records tabs without restructuring existing sheets.
                </p>
              </div>
            </div>

            <div className="p-5 flex items-start gap-3.5">
              <FolderKanban className="h-5 w-5 text-blue-700 shrink-0 mt-0.5" />
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  Drive Photo Linking & Upload
                </h2>
                <p className="mt-1 text-xs leading-relaxed text-slate-600">
                  Browse your training pictures folder, upload new session proof, and attach Drive links directly to sheet rows.
                </p>
              </div>
            </div>

            <div className="p-5 flex items-start gap-3.5">
              <Sparkles className="h-5 w-5 text-blue-700 shrink-0 mt-0.5" />
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  AI Photo-to-Record & Compliance Briefs
                </h2>
                <p className="mt-1 text-xs leading-relaxed text-slate-600">
                  Extract guard names, topic, trainer, and date from sign-in photos and summarize overdue certifications.
                </p>
              </div>
            </div>

            <div className="p-5 flex items-start gap-3.5">
              <Terminal className="h-5 w-5 text-blue-700 shrink-0 mt-0.5" />
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  Parameterized Google Apps Script
                </h2>
                <p className="mt-1 text-xs leading-relaxed text-slate-600">
                  Generate copy-ready scripts wired to your exact Spreadsheet ID, tab names, and Drive folder for scheduled automation.
                </p>
              </div>
            </div>
          </div>
        </div>
      </main>

      <footer className="border-t border-slate-200 bg-white px-6 py-4 text-xs text-slate-500 flex items-center justify-between">
        <span className="flex items-center gap-1.5">
          <ShieldCheck className="h-4 w-4 text-slate-400" />
          GuardTrack Training Operations
        </span>
        <span>Access tokens remain in session memory only</span>
      </footer>
    </div>
  );
};
