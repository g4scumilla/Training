import React, { useEffect, useState } from 'react';
import { Image as ImageIcon } from 'lucide-react';
import { fetchDriveImageBlobUrl } from '../services/googleApi';

interface DriveImageProps {
  fileId: string;
  alt: string;
  directUrl?: string;
  className?: string;
  fallbackLabel?: string;
}

function isSafeDirectImageUrl(url?: string): url is string {
  if (!url) return false;
  return url.startsWith('data:image/') || url.startsWith('blob:');
}

export const DriveImage: React.FC<DriveImageProps> = ({
  fileId,
  alt,
  directUrl,
  className = 'h-full w-full object-cover',
  fallbackLabel = 'Drive Photo',
}) => {
  const [srcUrl, setSrcUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  const safeDirectUrl = isSafeDirectImageUrl(directUrl) ? directUrl : null;

  useEffect(() => {
    let active = true;
    let objectUrl: string | null = null;

    if (safeDirectUrl) {
      setFailed(false);
      setSrcUrl(safeDirectUrl);
      return;
    }

    if (!fileId || fileId.startsWith('local-')) {
      setSrcUrl(null);
      setFailed(true);
      return;
    }

    setFailed(false);
    fetchDriveImageBlobUrl(fileId)
      .then((url) => {
        if (!active) {
          URL.revokeObjectURL(url);
          return;
        }
        objectUrl = url;
        setSrcUrl(url);
      })
      .catch(() => {
        if (active) setFailed(true);
      });

    return () => {
      active = false;
      if (objectUrl) {
        URL.revokeObjectURL(objectUrl);
      }
    };
  }, [fileId, safeDirectUrl]);

  if (failed || !srcUrl) {
    return (
      <div className="flex h-full w-full flex-col items-center justify-center bg-slate-100 px-3 text-center text-slate-400">
        <ImageIcon className="h-5 w-5 mb-1.5" />
        <span className="text-[11px] leading-tight line-clamp-2">{fallbackLabel}</span>
      </div>
    );
  }

  return (
    <img
      src={srcUrl}
      alt={alt}
      referrerPolicy="no-referrer"
      className={className}
      onError={() => setFailed(true)}
    />
  );
};
