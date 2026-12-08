import React, { useMemo, useState } from 'react';
import { ExternalLink, Folder, RefreshCw, Sparkles, Trash2, Upload } from 'lucide-react';
import { uploadImageToDrive } from '../services/googleApi';
import {
  ConfirmActionState,
  DriveImageFile,
  NormalizedTrainingRecord,
  WorkspaceConfig,
} from '../types/training';
import { DriveImage } from './DriveImage';

interface DriveGalleryViewProps {
  config: WorkspaceConfig | null;
  isGoogleConnected: boolean;
  images: DriveImageFile[];
  records: NormalizedTrainingRecord[];
  loading: boolean;
  onRefresh: () => Promise<void>;
  onOpenSetup: () => void;
  onConnectGoogle: () => void;
  onExtractAndLogPhoto: (photo: DriveImageFile) => void;
  requestConfirmation: (action: ConfirmActionState) => void;
  onLocalUploadPhoto: (file: File) => Promise<void>;
  onLocalDeletePhoto: (id: string) => void;
}

export const DriveGalleryView: React.FC<DriveGalleryViewProps> = ({
  config,
  isGoogleConnected,
  images,
  records,
  loading,
  onRefresh,
  onOpenSetup,
  onConnectGoogle,
  onExtractAndLogPhoto,
  requestConfirmation,
  onLocalUploadPhoto,
  onLocalDeletePhoto,
}) => {
  const [filterLinked, setFilterLinked] = useState<'all' | 'unlinked' | 'linked'>('all');

  const { linkedFileIds, linkedUrls } = useMemo(() => {
    const ids = new Set<string>();
    const urls = new Set<string>();
    records.forEach((r) => {
      if (r.photoFileId) ids.add(r.photoFileId);
      if (r.photoUrl) urls.add(r.photoUrl);
    });
    return { linkedFileIds: ids, linkedUrls: urls };
  }, [records]);

  const isImageLinked = (img: DriveImageFile) =>
    linkedFileIds.has(img.id) || Boolean(img.webViewLink && linkedUrls.has(img.webViewLink));

  const filteredImages = useMemo(() => {
    return images.filter((img) => {
      const linked = isImageLinked(img);
      if (filterLinked === 'linked') return linked;
      if (filterLinked === 'unlinked') return !linked;
      return true;
    });
  }, [images, linkedFileIds, linkedUrls, filterLinked]);

  const handleUploadPick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    if (!isGoogleConnected || !config) {
      await onLocalUploadPhoto(file);
      return;
    }

    requestConfirmation({
      title: 'Upload Training Picture to Google Drive?',
      description:
        'This will upload your selected image into Google Drive so it appears in your training gallery and can be linked to records.',
      targetLabel: 'Upload Details',
      details: [
        `File: ${file.name}`,
        `Folder: ${config.driveFolderName || 'My Drive'}`,
      ],
      confirmLabel: 'Upload Picture',
      onConfirm: async () => {
        await uploadImageToDrive(file, config.driveFolderId || undefined);
        await onRefresh();
      },
    });
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1 rounded-md border border-slate-200 bg-slate-100 p-1">
            {(
              [
                { id: 'all', label: `All (${images.length})` },
                {
                  id: 'unlinked',
                  label: `Unlinked (${images.filter((i) => !isImageLinked(i)).length})`,
                },
                {
                  id: 'linked',
                  label: `Linked (${images.filter((i) => isImageLinked(i)).length})`,
                },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilterLinked(tab.id)}
                className={`rounded px-3 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                  filterLinked === tab.id
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {isGoogleConnected && config ? (
            <button
              type="button"
              onClick={onOpenSetup}
              className="inline-flex items-center gap-1.5 text-xs text-slate-600 hover:text-slate-900"
            >
              <Folder className="h-3.5 w-3.5 text-slate-400" />
              <span>Folder: {config.driveFolderName}</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={onConnectGoogle}
              className="inline-flex items-center gap-1.5 text-xs text-blue-700 hover:underline"
            >
              <Folder className="h-3.5 w-3.5" />
              <span>Local Photo Library · Connect Google Drive later</span>
            </button>
          )}
        </div>

        <div className="flex items-center gap-2.5">
          {isGoogleConnected && (
            <button
              type="button"
              onClick={onRefresh}
              disabled={loading}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
          )}

          <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md bg-blue-700 px-3.5 py-2 text-xs font-medium text-white hover:bg-blue-800 whitespace-nowrap shrink-0">
            <Upload className="h-3.5 w-3.5" />
            <span>{isGoogleConnected ? 'Upload Picture' : 'Add Local Picture'}</span>
            <input
              type="file"
              accept="image/*"
              onChange={handleUploadPick}
              className="sr-only"
            />
          </label>
        </div>
      </div>

      {loading && images.length === 0 ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-64 rounded-lg border border-slate-200 bg-white animate-pulse" />
          ))}
        </div>
      ) : filteredImages.length === 0 ? (
        <div className="rounded-lg border border-slate-200 bg-white p-10 text-center">
          <p className="text-sm font-medium text-slate-900">
            {isGoogleConnected && config
              ? `No training pictures found in "${config.driveFolderName}".`
              : 'No local training pictures added yet.'}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {isGoogleConnected
              ? 'Upload a training sign-in photo or switch your connected Drive folder.'
              : 'Upload a training photo to test AI attendance extraction, or connect Google Drive later.'}
          </p>
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {filteredImages.map((img) => {
            const isLinked = isImageLinked(img);
            const isLocal = Boolean(img.webViewLink?.startsWith('data:image/'));
            return (
              <div
                key={img.id}
                className="flex flex-col overflow-hidden rounded-lg border border-slate-200 bg-white"
              >
                <div className="aspect-[4/3] w-full bg-slate-100 border-b border-slate-200">
                  <DriveImage
                    fileId={img.id}
                    directUrl={isLocal ? img.webViewLink : undefined}
                    alt={img.name}
                    fallbackLabel={img.name}
                  />
                </div>
                <div className="flex flex-1 flex-col justify-between p-3.5 space-y-3">
                  <div>
                    <p className="truncate text-xs font-semibold text-slate-900" title={img.name}>
                      {img.name}
                    </p>
                    <p className="mt-1 text-[11px] text-slate-500 tabular-nums">
                      {img.modifiedTime ? img.modifiedTime.slice(0, 10) : 'Image'}
                      <span className="mx-1.5" aria-hidden="true">·</span>
                      <span className={isLinked ? 'text-emerald-700 font-medium' : 'text-amber-700'}>
                        {isLinked ? 'Linked' : 'Unlinked'}
                      </span>
                    </p>
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-100">
                    <button
                      type="button"
                      onClick={() => onExtractAndLogPhoto(img)}
                      className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-700 hover:text-blue-800"
                    >
                      <Sparkles className="h-3.5 w-3.5" />
                      Extract & Log
                    </button>
                    {isLocal ? (
                      <button
                        type="button"
                        onClick={() => onLocalDeletePhoto(img.id)}
                        className="inline-flex items-center gap-1 text-[11px] text-slate-500 hover:text-red-600"
                      >
                        <Trash2 className="h-3 w-3" />
                        Remove
                      </button>
                    ) : (
                      img.webViewLink && (
                        <a
                          href={img.webViewLink}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 text-[11px] text-slate-500 hover:text-slate-800"
                        >
                          Drive
                          <ExternalLink className="h-3 w-3" />
                        </a>
                      )
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
