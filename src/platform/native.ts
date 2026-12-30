/**
 * Android bridges for browser features that do not work inside a WebView:
 * printing, file downloads and the hardware back button.
 */
import { registerPlugin } from '@capacitor/core';
import { App as CapApp } from '@capacitor/app';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { isNativeAndroid } from './target';

interface NativePrintPlugin {
  print(): Promise<void>;
  printHtml(options: { html: string }): Promise<void>;
}

const NativePrint = registerPlugin<NativePrintPlugin>('NativePrint');

const reportError = (message: string) => (err: unknown) => {
  const text = err instanceof Error ? err.message : String(err);
  // Closing the share sheet is not an error.
  if (/cancel/i.test(text)) return;
  window.alert(`${message}\n${text}`);
};

export function printHtml(html: string): void {
  NativePrint.printHtml({ html }).catch(reportError('تعذرت الطباعة.'));
}

/** Stand-in for window.open('') when a screen builds its own print document. */
export function createPrintWindow() {
  const doc = document.implementation.createHTMLDocument('');
  return {
    document: doc,
    focus: () => undefined,
    print: () => printHtml(`<!doctype html>${doc.documentElement.outerHTML}`),
  };
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

async function saveAndShare(blobPromise: Promise<Blob>, fileName: string) {
  const data = await blobToBase64(await blobPromise);
  const path = fileName.replace(/[\\/:*?"<>|]/g, '_');
  const { uri } = await Filesystem.writeFile({ path, data, directory: Directory.Cache });
  await Share.share({ title: path, files: [uri] });
}

export function installNativeBridges(): void {
  if (!isNativeAndroid()) return;

  window.print = () => {
    NativePrint.print().catch(reportError('تعذرت الطباعة.'));
  };

  const handleDownload = (a: HTMLAnchorElement): boolean => {
    if (!a.hasAttribute('download') || !/^(blob|data):/.test(a.href)) return false;
    // fetch() starts now, before the caller revokes the blob URL.
    const blob = fetch(a.href).then((r) => r.blob());
    saveAndShare(blob, a.download || 'file').catch(reportError('تعذر حفظ الملف.'));
    return true;
  };

  // Programmatic downloads (including XLSX.writeFile).
  const originalClick = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function (this: HTMLAnchorElement) {
    if (!handleDownload(this)) originalClick.call(this);
  };

  // Downloads tapped directly by the user.
  document.addEventListener(
    'click',
    (event) => {
      const a = (event.target as Element | null)?.closest?.('a');
      if (a && handleDownload(a as HTMLAnchorElement)) event.preventDefault();
    },
    true
  );

  void CapApp.addListener('backButton', ({ canGoBack }) => {
    if (canGoBack) window.history.back();
    else void CapApp.minimizeApp();
  });
}
