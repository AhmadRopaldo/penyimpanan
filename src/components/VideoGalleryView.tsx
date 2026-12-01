import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Download,
  Film,
  FolderPlus,
  Lock,
  Maximize,
  Pause,
  PictureInPicture2,
  Play,
  Star,
  Trash2,
  UploadCloud,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { getT } from '../i18n';
import { fetchProtectedBlobUrl, mintMediaStreamUrl } from '../services/api';
import type { AlbumItem, CloudFileItem, LanguageCode } from '../types';
import { formatBytes, formatDuration, timestampToMs } from '../utils/format';

interface VideoGalleryViewProps {
  lang: LanguageCode;
  videos: CloudFileItem[];
  albums: AlbumItem[];
  searchQuery: string;
  onCreateAlbum: (name: string, mediaType: 'photo' | 'video') => Promise<void>;
  onToggleFavorite: (file: CloudFileItem) => Promise<void>;
  onTrashFiles: (fileIds: string[]) => Promise<void>;
  onDownloadFile: (file: CloudFileItem) => Promise<void>;
  onSavePlaybackPosition: (file: CloudFileItem, seconds: number) => Promise<void>;
  onLockVault: () => void;
  onOpenUpload: () => void;
  initialOpenFileId?: string | null;
}

const LazyVideoThumb: React.FC<{ file: CloudFileItem }> = ({ file }) => {
  const [src, setSrc] = useState('');

  useEffect(() => {
    if (!file.hasThumbnail) return;
    let active = true;
    let url = '';
    void fetchProtectedBlobUrl(file.id, true)
      .then((u) => {
        if (!active) {
          URL.revokeObjectURL(u);
          return;
        }
        url = u;
        setSrc(u);
      })
      .catch(() => {});
    return () => {
      active = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [file.id, file.hasThumbnail]);

  if (!src) {
    return (
      <div className="w-full h-full flex items-center justify-center bg-slate-900 text-slate-500">
        <Film className="h-8 w-8" />
      </div>
    );
  }
  return <img src={src} alt={file.name} className="w-full h-full object-cover" referrerPolicy="no-referrer" />;
};

export const VideoGalleryView: React.FC<VideoGalleryViewProps> = ({
  lang,
  videos,
  albums,
  searchQuery,
  onCreateAlbum,
  onToggleFavorite,
  onTrashFiles,
  onDownloadFile,
  onSavePlaybackPosition,
  onLockVault,
  onOpenUpload,
  initialOpenFileId,
}) => {
  const t = getT(lang);
  const [activeAlbumId, setActiveAlbumId] = useState('');
  const [showNewAlbum, setShowNewAlbum] = useState(false);
  const [newAlbumName, setNewAlbumName] = useState('');

  // Active Video Player State
  const [activeVideo, setActiveVideo] = useState<CloudFileItem | null>(null);
  const [streamUrl, setStreamUrl] = useState('');
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [muted, setMuted] = useState(false);
  const [volume, setVolume] = useState(1);
  const videoRef = useRef<HTMLVideoElement>(null);
  const playerContainerRef = useRef<HTMLDivElement>(null);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    let list = videos.filter((v) => !v.isTrashed);
    if (activeAlbumId) list = list.filter((v) => v.albumId === activeAlbumId);
    if (q) list = list.filter((v) => v.name.toLowerCase().includes(q));
    return [...list].sort((a, b) => timestampToMs(b.createdAt) - timestampToMs(a.createdAt));
  }, [videos, activeAlbumId, searchQuery]);

  useEffect(() => {
    if (initialOpenFileId) {
      const target = filtered.find((v) => v.id === initialOpenFileId);
      if (target) setActiveVideo(target);
    }
  }, [initialOpenFileId, filtered]);

  useEffect(() => {
    if (!activeVideo) {
      setStreamUrl('');
      setIsPlaying(false);
      return;
    }
    let active = true;
    setStreamUrl('');
    void mintMediaStreamUrl(activeVideo.id).then((url) => {
      if (active) setStreamUrl(url);
    });
    return () => {
      active = false;
    };
  }, [activeVideo]);

  const closePlayer = () => {
    if (activeVideo && videoRef.current) {
      const pos = Math.floor(videoRef.current.currentTime || 0);
      if (pos > 0) {
        void onSavePlaybackPosition(activeVideo, pos);
      }
    }
    setActiveVideo(null);
  };

  const togglePlay = () => {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) {
      void v.play();
    } else {
      v.pause();
    }
  };

  const handlePiP = async () => {
    const v = videoRef.current;
    if (!v || !document.pictureInPictureEnabled) return;
    if (document.pictureInPictureElement) {
      await document.exitPictureInPicture();
    } else {
      await v.requestPictureInPicture();
    }
  };

  const handleFullscreen = async () => {
    const el = playerContainerRef.current;
    if (!el) return;
    if (document.fullscreenElement) {
      await document.exitFullscreen();
    } else {
      await el.requestFullscreen();
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-slate-100">
            {t.gallery.videoTitle}
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            {filtered.length} {t.nav.videos.toLowerCase()} · {formatBytes(filtered.reduce((s, v) => s + v.sizeBytes, 0))}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onLockVault}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 min-h-[40px]"
          >
            <Lock className="h-4 w-4 text-[#2563EB]" />
            {t.vault.manualLock}
          </button>
          <button
            type="button"
            onClick={() => setShowNewAlbum(true)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 min-h-[40px]"
          >
            <FolderPlus className="h-4 w-4" />
            {t.gallery.createAlbum}
          </button>
          <button
            type="button"
            onClick={onOpenUpload}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#2563EB] px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-700 min-h-[40px]"
          >
            <UploadCloud className="h-4 w-4" />
            {t.nav.upload}
          </button>
        </div>
      </div>

      {/* Video Albums */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1">
        <button
          type="button"
          onClick={() => setActiveAlbumId('')}
          className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 min-h-[36px] ${
            activeAlbumId === ''
              ? 'bg-[#2563EB] text-white'
              : 'border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300'
          }`}
        >
          {t.gallery.allMedia}
        </button>
        {albums
          .filter((a) => a.mediaType === 'video')
          .map((alb) => (
            <button
              key={alb.id}
              type="button"
              onClick={() => setActiveAlbumId(alb.id)}
              className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 min-h-[36px] ${
                activeAlbumId === alb.id
                  ? 'bg-[#2563EB] text-white'
                  : 'border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300'
              }`}
            >
              {alb.name}
            </button>
          ))}
      </div>

      {filtered.length === 0 ? (
        <div className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-10 text-center">
          <Film className="mx-auto h-10 w-10 text-slate-300 dark:text-slate-700" />
          <p className="mt-3 text-sm text-slate-500 dark:text-slate-400">{t.gallery.noVideos}</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {filtered.map((video) => (
            <div
              key={video.id}
              className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden flex flex-col"
            >
              <button
                type="button"
                onClick={() => setActiveVideo(video)}
                className="relative aspect-video w-full bg-slate-900 overflow-hidden group"
              >
                <LazyVideoThumb file={video} />
                <div className="absolute inset-0 bg-black/25 group-hover:bg-black/40 transition-colors flex items-center justify-center">
                  <div className="h-12 w-12 rounded-full bg-white/90 text-slate-900 flex items-center justify-center shadow-lg">
                    <Play className="h-5 w-5 fill-current ml-0.5" />
                  </div>
                </div>
                {video.durationSec > 0 && (
                  <span className="absolute bottom-2 right-2 rounded-md bg-black/75 px-2 py-0.5 text-[11px] font-mono tabular-nums text-white">
                    {formatDuration(video.durationSec)}
                  </span>
                )}
              </button>

              <div className="p-4 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                    {video.name}
                  </p>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                    {formatBytes(video.sizeBytes)}
                    {video.lastPlaybackSec > 2
                      ? ` · ${t.gallery.resumeFrom} ${formatDuration(video.lastPlaybackSec)}`
                      : ''}
                  </p>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => void onToggleFavorite(video)}
                    className="p-2 rounded-lg text-slate-400 hover:text-amber-500"
                    aria-label={t.files.favorite}
                  >
                    <Star className={`h-4 w-4 ${video.isFavorite ? 'text-amber-500 fill-amber-500' : ''}`} />
                  </button>
                  <button
                    type="button"
                    onClick={() => void onDownloadFile(video)}
                    className="p-2 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                    aria-label={t.files.download}
                  >
                    <Download className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => void onTrashFiles([video.id])}
                    className="p-2 rounded-lg text-slate-400 hover:text-red-600"
                    aria-label={t.files.delete}
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Custom Built-in Video Player Modal */}
      {activeVideo && (
        <div className="fixed inset-0 z-50 bg-slate-950/95 flex items-center justify-center p-2 sm:p-6">
          <div
            ref={playerContainerRef}
            className="w-full max-w-5xl rounded-3xl border border-white/10 bg-slate-950 overflow-hidden flex flex-col"
          >
            <div className="px-5 py-3.5 border-b border-white/10 flex items-center justify-between gap-4 text-white">
              <div className="min-w-0">
                <p className="text-sm font-semibold truncate">{activeVideo.name}</p>
                <p className="text-xs text-slate-400 tabular-nums">{formatBytes(activeVideo.sizeBytes)}</p>
              </div>
              <button
                type="button"
                onClick={closePlayer}
                className="p-2 rounded-xl hover:bg-white/10"
                aria-label={t.common.close}
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="relative aspect-video bg-black flex items-center justify-center">
              {streamUrl ? (
                <video
                  ref={videoRef}
                  src={streamUrl}
                  playsInline
                  className="w-full h-full"
                  onClick={togglePlay}
                  onLoadedMetadata={(e) => {
                    const v = e.currentTarget;
                    setDuration(v.duration || activeVideo.durationSec || 0);
                    if (activeVideo.lastPlaybackSec > 2 && activeVideo.lastPlaybackSec < (v.duration || 999999)) {
                      v.currentTime = activeVideo.lastPlaybackSec;
                    }
                    v.playbackRate = playbackRate;
                  }}
                  onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
                  onPlay={() => setIsPlaying(true)}
                  onPause={() => {
                    setIsPlaying(false);
                    if (videoRef.current) {
                      void onSavePlaybackPosition(activeVideo, Math.floor(videoRef.current.currentTime));
                    }
                  }}
                />
              ) : (
                <p className="text-sm text-slate-400">{t.common.loading}</p>
              )}
            </div>

            {/* Player Controls */}
            <div className="px-5 py-4 bg-slate-900 text-white space-y-3">
              <div className="flex items-center gap-3">
                <span className="text-xs font-mono tabular-nums text-slate-400 w-12">
                  {formatDuration(currentTime)}
                </span>
                <input
                  type="range"
                  min={0}
                  max={duration || 100}
                  step={0.5}
                  value={currentTime}
                  onChange={(e) => {
                    const val = Number(e.target.value);
                    setCurrentTime(val);
                    if (videoRef.current) videoRef.current.currentTime = val;
                  }}
                  className="flex-1 accent-[#2563EB]"
                />
                <span className="text-xs font-mono tabular-nums text-slate-400 w-12 text-right">
                  {formatDuration(duration)}
                </span>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={togglePlay}
                    className="p-2.5 rounded-xl bg-[#2563EB] hover:bg-blue-700"
                    aria-label={isPlaying ? 'Pause' : 'Play'}
                  >
                    {isPlaying ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      const next = !muted;
                      setMuted(next);
                      if (videoRef.current) videoRef.current.muted = next;
                    }}
                    className="p-2 rounded-xl hover:bg-white/10"
                    aria-label="Mute"
                  >
                    {muted || volume === 0 ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
                  </button>

                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={muted ? 0 : volume}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      setVolume(val);
                      setMuted(val === 0);
                      if (videoRef.current) {
                        videoRef.current.volume = val;
                        videoRef.current.muted = val === 0;
                      }
                    }}
                    className="w-20 accent-[#2563EB]"
                  />
                </div>

                <div className="flex items-center gap-2">
                  <select
                    value={playbackRate}
                    onChange={(e) => {
                      const rate = Number(e.target.value);
                      setPlaybackRate(rate);
                      if (videoRef.current) videoRef.current.playbackRate = rate;
                    }}
                    className="rounded-xl bg-slate-800 border border-slate-700 px-2.5 py-1.5 text-xs font-mono"
                    aria-label={t.gallery.playbackSpeed}
                  >
                    {[0.5, 0.75, 1, 1.25, 1.5, 2].map((r) => (
                      <option key={r} value={r}>
                        {r}x
                      </option>
                    ))}
                  </select>

                  {document.pictureInPictureEnabled && (
                    <button
                      type="button"
                      onClick={() => void handlePiP()}
                      className="p-2 rounded-xl hover:bg-white/10"
                      aria-label={t.gallery.pip}
                    >
                      <PictureInPicture2 className="h-4 w-4" />
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => void onDownloadFile(activeVideo)}
                    className="p-2 rounded-xl hover:bg-white/10"
                    aria-label={t.files.download}
                  >
                    <Download className="h-4 w-4" />
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleFullscreen()}
                    className="p-2 rounded-xl hover:bg-white/10"
                    aria-label="Fullscreen"
                  >
                    <Maximize className="h-4 w-4" />
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* New Album Modal */}
      {showNewAlbum && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4">
          <div className="w-full max-w-sm rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6">
            <h3 className="text-base font-bold">{t.gallery.createAlbum}</h3>
            <input
              type="text"
              autoFocus
              value={newAlbumName}
              onChange={(e) => setNewAlbumName(e.target.value)}
              placeholder={t.gallery.albumName}
              className="mt-4 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-2.5 text-sm min-h-[44px]"
            />
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowNewAlbum(false)}
                className="px-4 py-2 rounded-xl text-xs font-medium"
              >
                {t.files.cancel}
              </button>
              <button
                type="button"
                onClick={async () => {
                  if (!newAlbumName.trim()) return;
                  await onCreateAlbum(newAlbumName.trim(), 'video');
                  setNewAlbumName('');
                  setShowNewAlbum(false);
                }}
                className="px-4 py-2 rounded-xl bg-[#2563EB] text-xs font-semibold text-white"
              >
                {t.files.create}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
