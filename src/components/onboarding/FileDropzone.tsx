'use client';

import React, { useRef, useState } from 'react';
import { UploadCloud, CheckCircle2, AlertCircle, RefreshCw, Trash2, FileCheck } from 'lucide-react';
import { apiFetch } from '@/lib/api-fetch';

interface FileDropzoneProps {
  onFileUploaded: (data: { resumeUrl: string | null; fileName: string; skills: string[]; yearsExperience: number }) => void;
  currentResumeUrl?: string | null;
  currentFileName?: string | null;
  onRemove?: () => void | Promise<void>;
}

const MAX_FILE_SIZE_BYTES = 5 * 1024 * 1024;

export const FileDropzone: React.FC<FileDropzoneProps> = ({
  onFileUploaded,
  currentResumeUrl,
  currentFileName,
  onRemove,
}) => {
  const [isDragging, setIsDragging] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [isRemoving, setIsRemoving] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [processedFileName, setProcessedFileName] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const displayedFileName = currentFileName || processedFileName;
  const hasProcessedResume = Boolean(currentResumeUrl || displayedFileName);

  const processFile = async (file: File) => {
    const hasSupportedExtension = /\.(pdf|docx)$/i.test(file.name);
    const hasSupportedMime = [
      'application/pdf',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    ].includes(file.type);

    if (!hasSupportedExtension || (file.type && !hasSupportedMime)) {
      setUploadError('Upload a valid PDF or DOCX resume.');
      return;
    }
    if (file.size > MAX_FILE_SIZE_BYTES) {
      setUploadError('File size exceeds the 5 MB limit.');
      return;
    }

    setUploadError(null);
    setIsUploading(true);
    try {
      const formData = new FormData();
      formData.append('file', file);
      const response = await apiFetch('/api/resume/upload', { method: 'POST', body: formData });
      const result = await response.json();

      if (!response.ok || !result.success) {
        throw new Error(result.error || 'Resume processing failed.');
      }

      // The upload endpoint parses the actual file and returns its result. Do not
      // call /api/resume/parse again with only a URL (which used to select sample data).
      const parsed = result.parsed_json && typeof result.parsed_json === 'object' ? result.parsed_json : {};
      const skills = Array.isArray(parsed.skills)
        ? parsed.skills.filter((skill: unknown): skill is string => typeof skill === 'string')
        : [];
      const yearsExperience =
        typeof parsed.years_experience === 'number' && Number.isFinite(parsed.years_experience)
          ? parsed.years_experience
          : 0;
      const fileName = result.file_name || file.name;
      setProcessedFileName(fileName);
      onFileUploaded({ resumeUrl: null, fileName, skills, yearsExperience });
    } catch (error: unknown) {
      setUploadError(error instanceof Error ? error.message : 'Resume processing failed.');
    } finally {
      setIsUploading(false);
    }
  };

  const handleRemove = async () => {
    setIsRemoving(true);
    setUploadError(null);
    try {
      await onRemove?.();
      setProcessedFileName(null);
    } catch (error: unknown) {
      setUploadError(error instanceof Error ? error.message : 'Could not remove resume data.');
    } finally {
      setIsRemoving(false);
    }
  };

  const handleDrop = (event: React.DragEvent) => {
    event.preventDefault();
    setIsDragging(false);
    const file = event.dataTransfer.files?.[0];
    if (file) void processFile(file);
  };

  return (
    <div className="space-y-3">
      <input
        type="file"
        ref={fileInputRef}
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) void processFile(file);
          event.target.value = '';
        }}
        accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
        className="hidden"
      />

      {uploadError && (
        <div className="p-3 rounded-xl bg-[#FFF1F2] border border-rose-200 text-rose-800 text-xs flex items-center gap-2">
          <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
          <span>{uploadError}</span>
        </div>
      )}

      {!hasProcessedResume ? (
        <div
          onClick={() => !isUploading && fileInputRef.current?.click()}
          onDragOver={(event) => {
            event.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={(event) => {
            event.preventDefault();
            setIsDragging(false);
          }}
          onDrop={handleDrop}
          className={`border-2 border-dashed rounded-2xl p-8 text-center cursor-pointer transition-all duration-300 flex flex-col items-center justify-center gap-3 ${
            isDragging
              ? 'border-cyan-600 bg-[#FDEDE9] scale-[1.01]'
              : 'border-[#D9C9C5] hover:border-cyan-500 bg-[#FBF8F7] hover:bg-slate-50'
          }`}
        >
          <div className="w-14 h-14 rounded-2xl bg-white text-cyan-600 border border-[#EFDFDB] flex items-center justify-center shadow-sm">
            {isUploading ? <RefreshCw className="w-6 h-6 animate-spin" /> : <UploadCloud className="w-7 h-7" />}
          </div>
          <div>
            <p className="text-sm font-bold text-[#342725] font-heading">
              {isUploading ? 'Reading and extracting resume details…' : 'Drag & drop your resume here, or browse files'}
            </p>
            <p className="text-xs text-[#9B8782] mt-1">PDF or DOCX, up to 5 MB</p>
          </div>
        </div>
      ) : (
        <div className="p-4 rounded-xl bg-[#FDEDE9] border border-cyan-200 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-cyan-600 text-white flex items-center justify-center shadow-sm shrink-0">
              <FileCheck className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-bold text-[#342725] truncate max-w-sm">{displayedFileName || 'Resume processed'}</p>
              <span className="text-[11px] font-semibold text-cyan-800 flex items-center gap-1 mt-0.5">
                <CheckCircle2 className="w-3 h-3 text-cyan-600" />
                Extracted profile data saved; original file discarded
              </span>
            </div>
          </div>
          {onRemove && (
            <button
              type="button"
              onClick={() => void handleRemove()}
              disabled={isRemoving || isUploading}
              className="p-2 text-[#9B8782] hover:text-rose-600 hover:bg-rose-50 rounded-xl transition-colors cursor-pointer disabled:opacity-50"
              title="Remove extracted resume data"
            >
              {isRemoving ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Trash2 className="w-4 h-4" />}
            </button>
          )}
        </div>
      )}

      <p className="text-[11px] leading-relaxed text-slate-500">
        Your original file is processed in memory and discarded. Structured details are used for job matching. If an AI provider is configured, resume text is sent to it for extraction.
      </p>
    </div>
  );
};
