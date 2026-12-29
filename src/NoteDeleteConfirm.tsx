import { createPortal } from "react-dom";
import { FileText } from "lucide-react";

/** Confirmation shown before a Team or Personal note is deleted. Shows which note it is. */
export default function NoteDeleteConfirm({ title, detail, onCancel, onConfirm }: {
  title?: string;
  detail?: string;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  return createPortal(
    <div className="fixed inset-0 z-[9999] flex items-end sm:items-center justify-center bg-black/70 backdrop-blur-sm sm:p-4">
      <div role="alertdialog" aria-label="Delete this note?"
        className="w-full sm:max-w-sm max-h-[94dvh] overflow-y-auto p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] rounded-t-3xl sm:rounded-3xl bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 shadow-2xl">
        <h2 className="text-[19px] font-extrabold text-gray-900 dark:text-white mb-1.5">Delete this note?</h2>
        <p className="text-[13.5px] leading-relaxed text-gray-500 dark:text-gray-400 mb-4">It will be permanently removed. This cannot be undone.</p>
        {title && (
          <div className="flex items-center gap-2.5 p-3 mb-4 rounded-2xl border border-gray-200 dark:border-gray-700">
            <FileText size={18} className="shrink-0 text-gray-500 dark:text-gray-400" />
            <div className="min-w-0">
              <p className="text-sm font-bold text-gray-900 dark:text-white line-clamp-2 break-words">{title}</p>
              {detail && <p className="text-xs text-gray-500 dark:text-gray-400 truncate">{detail}</p>}
            </div>
          </div>
        )}
        <div className="flex gap-2">
          <button type="button" onClick={onCancel}
            className="flex-1 min-h-[46px] rounded-2xl text-sm font-bold bg-gray-100 dark:bg-gray-700/60 text-gray-700 dark:text-gray-200">
            Cancel
          </button>
          <button type="button" onClick={onConfirm}
            className="flex-1 min-h-[46px] rounded-2xl text-sm font-bold text-white bg-red-500 hover:bg-red-600">
            Delete note
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
