import React, { useState } from 'react';
import { ShieldCheck } from 'lucide-react';

interface G4SLogoProps {
  className?: string;
  alt?: string;
}

export const G4SLogo: React.FC<G4SLogoProps> = ({
  className = 'h-10 w-auto',
  alt = 'G4S — An Allied Universal Company',
}) => {
  const [failed, setFailed] = useState(false);

  if (failed) {
    return (
      <div
        className={`inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-slate-900 ${className}`}
        aria-label={alt}
      >
        <ShieldCheck className="h-4 w-4 text-red-700 shrink-0" />
        <span className="font-display text-sm font-bold tracking-tight">G4S</span>
      </div>
    );
  }

  return (
    <img
      src={`${import.meta.env.BASE_URL}assets/aistudio/G4S_One-Company_Logo_180x136_e4cbde37.png`}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={`object-contain select-none ${className}`}
    />
  );
};
