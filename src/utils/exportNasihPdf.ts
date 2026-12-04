import { jsPDF } from 'jspdf';
import type { Lang, NasihMessage } from '../types.ts';

function stripMarkdownForPdf(text: string): string {
  return text
    .replace(/```[\s\S]*?```/g, '')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/[*_#`>~]/g, '')
    .replace(/\r/g, '')
    .trim();
}

function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const paragraphs = text.split('\n');
  const lines: string[] = [];

  for (const para of paragraphs) {
    const trimmed = para.trim();
    if (!trimmed) {
      lines.push('');
      continue;
    }
    const words = trimmed.split(/\s+/);
    let current = '';
    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (ctx.measureText(candidate).width <= maxWidth) {
        current = candidate;
      } else {
        if (current) lines.push(current);
        current = word;
      }
    }
    if (current) lines.push(current);
  }
  return lines;
}

export async function exportNasihConversationToPdf(
  messages: NasihMessage[],
  lang: Lang
): Promise<void> {
  if (typeof document !== 'undefined' && document.fonts?.ready) {
    await document.fonts.ready.catch(() => {});
  }

  const isAr = lang === 'ar';
  // A4 proportions at high DPI (1240 x 1754 px -> crisp 150dpi print quality)
  const PAGE_W = 1240;
  const PAGE_H = 1754;
  const MARGIN_X = 76;
  const CONTENT_W = PAGE_W - MARGIN_X * 2;
  const FOOTER_H = 74;
  const BODY_FONT = isAr
    ? '"IBM Plex Sans Arabic", "Cairo", system-ui, sans-serif'
    : '"IBM Plex Sans Arabic", system-ui, sans-serif';
  const DISPLAY_FONT = '"Cairo", "IBM Plex Sans Arabic", system-ui, sans-serif';

  const pages: HTMLCanvasElement[] = [];

  const createPage = (pageNum: number) => {
    const canvas = document.createElement('canvas');
    canvas.width = PAGE_W;
    canvas.height = PAGE_H;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, PAGE_W, PAGE_H);

    let y = 0;
    if (pageNum === 1) {
      // Editorial Royal Navy Header Banner
      ctx.fillStyle = '#071121';
      ctx.fillRect(0, 0, PAGE_W, 180);
      ctx.fillStyle = '#D4AF37';
      ctx.fillRect(0, 174, PAGE_W, 6);

      ctx.direction = isAr ? 'rtl' : 'ltr';
      ctx.textAlign = isAr ? 'right' : 'left';
      const anchorX = isAr ? PAGE_W - MARGIN_X : MARGIN_X;

      ctx.fillStyle = '#F5D061';
      ctx.font = `700 22px ${DISPLAY_FONT}`;
      ctx.fillText(
        isAr ? 'حاجاتي ومحتاجاتي · نفع واستنفع: الناس للناس' : 'Hagati & Mehtagati · People for People',
        anchorX,
        62
      );

      ctx.fillStyle = '#FFFFFF';
      ctx.font = `800 38px ${DISPLAY_FONT}`;
      ctx.fillText(
        isAr ? 'سجل استشارات ناصح (قرار بذكاء)' : 'Nasih Consultation Transcript',
        anchorX,
        114
      );

      const dateStr = new Date().toLocaleString(isAr ? 'ar-EG' : 'en-US', {
        dateStyle: 'medium',
        timeStyle: 'short',
      });
      ctx.fillStyle = '#CBD5E1';
      ctx.font = `400 20px ${BODY_FONT}`;
      ctx.fillText(
        isAr
          ? `تاريخ الحفظ: ${dateStr}  ·  عدد الرسائل: ${messages.length}`
          : `Exported: ${dateStr}  ·  Messages: ${messages.length}`,
        anchorX,
        152
      );
      y = 216;
    } else {
      ctx.fillStyle = '#071121';
      ctx.fillRect(0, 0, PAGE_W, 10);
      y = 64;
    }

    pages.push(canvas);
    return { canvas, ctx, y };
  };

  let current = createPage(1);

  const ensureSpace = (neededHeight: number) => {
    if (current.y + neededHeight > PAGE_H - FOOTER_H) {
      current = createPage(pages.length + 1);
    }
  };

  const drawRoundedRect = (
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
    r: number
  ) => {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  };

  const PAD_X = 28;
  const PAD_Y = 22;
  const TEXT_MAX_W = CONTENT_W - PAD_X * 2;
  const LINE_H = 34;

  for (const msg of messages) {
    const isUser = msg.role === 'user';
    const ctx = current.ctx;
    ctx.font = `400 22px ${BODY_FONT}`;
    const cleanText = stripMarkdownForPdf(msg.text);
    const bodyLines = wrapTextLines(ctx, cleanText, TEXT_MAX_W);

    // Extra metadata lines (drafts, matched listings, toolsUsed)
    const extraLines: string[] = [];
    const msgDrafts =
      msg.drafts && msg.drafts.length > 0 ? msg.drafts : msg.draft ? [msg.draft] : [];
    if (msgDrafts.length > 0) {
      extraLines.push(
        isAr
          ? `المسودات المقترحة (${msgDrafts.length}):`
          : `Prepared Drafts (${msgDrafts.length}):`
      );
      msgDrafts.forEach((d, idx) => {
        const title = isAr ? d.titleAr : d.titleEn;
        const area = isAr ? `${d.neighborhoodAr}، ${d.governorateAr}` : `${d.neighborhoodEn}, ${d.governorateEn}`;
        extraLines.push(`• ${idx + 1}) ${title} — ${area}`);
      });
    }
    if (msg.matchedListings && msg.matchedListings.length > 0) {
      extraLines.push(
        isAr
          ? `فرص مطابقة (${msg.matchedListings.length}): ${msg.matchedListings
              .slice(0, 3)
              .map((l) => l.titleAr)
              .join(' | ')}`
          : `Matched Listings (${msg.matchedListings.length}): ${msg.matchedListings
              .slice(0, 3)
              .map((l) => l.titleEn)
              .join(' | ')}`
      );
    }
    if (msg.toolsUsed && msg.toolsUsed.length > 0) {
      extraLines.push(
        isAr
          ? `ناصح عمل إيه؟ ${msg.toolsUsed.join(' • ')}`
          : `What Nasih did: ${msg.toolsUsed.join(' • ')}`
      );
    }

    ctx.font = `500 18px ${BODY_FONT}`;
    const wrappedExtras: string[] = [];
    for (const extra of extraLines) {
      wrappedExtras.push(...wrapTextLines(ctx, extra, TEXT_MAX_W));
    }

    const headerH = 34;
    const bodyH = Math.max(1, bodyLines.length) * LINE_H;
    const extraH = wrappedExtras.length > 0 ? 18 + wrappedExtras.length * 26 : 0;
    const boxH = PAD_Y * 2 + headerH + bodyH + extraH;

    ensureSpace(boxH + 20);
    const drawCtx = current.ctx;
    const boxX = MARGIN_X;
    const boxY = current.y;

    // Card fill & border
    drawRoundedRect(drawCtx, boxX, boxY, CONTENT_W, boxH, 16);
    drawCtx.fillStyle = isUser ? '#0B1528' : '#F8FAFC';
    drawCtx.fill();
    drawCtx.lineWidth = 2;
    drawCtx.strokeStyle = isUser ? '#1E293B' : '#CBD5E1';
    drawCtx.stroke();

    // Accent strip on leading edge
    drawCtx.fillStyle = isUser ? '#F5D061' : '#0284C7';
    const stripX = isAr ? boxX + CONTENT_W - 7 : boxX;
    drawCtx.fillRect(stripX, boxY + 12, 7, boxH - 24);

    // Role + timestamp header
    drawCtx.direction = isAr ? 'rtl' : 'ltr';
    const textAnchorX = isAr ? boxX + CONTENT_W - PAD_X : boxX + PAD_X;
    const oppAnchorX = isAr ? boxX + PAD_X : boxX + CONTENT_W - PAD_X;

    drawCtx.textAlign = isAr ? 'right' : 'left';
    drawCtx.font = `700 20px ${DISPLAY_FONT}`;
    drawCtx.fillStyle = isUser ? '#F5D061' : '#0369A1';
    drawCtx.fillText(
      isUser
        ? isAr
          ? 'أنت'
          : 'You'
        : isAr
          ? 'ناصح — قرار بذكاء'
          : 'Nasih — Smart Decision',
      textAnchorX,
      boxY + PAD_Y + 18
    );

    drawCtx.textAlign = isAr ? 'left' : 'right';
    drawCtx.font = `400 17px ${BODY_FONT}`;
    drawCtx.fillStyle = isUser ? '#94A3B8' : '#64748B';
    drawCtx.fillText(msg.timestamp, oppAnchorX, boxY + PAD_Y + 18);

    // Body text
    drawCtx.textAlign = isAr ? 'right' : 'left';
    drawCtx.font = `400 22px ${BODY_FONT}`;
    drawCtx.fillStyle = isUser ? '#F8FAFC' : '#0F172A';
    let cursorY = boxY + PAD_Y + headerH + 22;
    for (const line of bodyLines) {
      if (line) {
        drawCtx.fillText(line, textAnchorX, cursorY);
      }
      cursorY += LINE_H;
    }

    // Extra metadata (drafts, matches, toolsUsed)
    if (wrappedExtras.length > 0) {
      drawCtx.strokeStyle = isUser ? 'rgba(255,255,255,0.14)' : '#E2E8F0';
      drawCtx.lineWidth = 1.5;
      drawCtx.beginPath();
      drawCtx.moveTo(boxX + PAD_X, cursorY - 10);
      drawCtx.lineTo(boxX + CONTENT_W - PAD_X, cursorY - 10);
      drawCtx.stroke();

      cursorY += 14;
      drawCtx.font = `500 18px ${BODY_FONT}`;
      drawCtx.fillStyle = isUser ? '#CBD5E1' : '#475569';
      for (const line of wrappedExtras) {
        drawCtx.fillText(line, textAnchorX, cursorY);
        cursorY += 26;
      }
    }

    current.y += boxH + 20;
  }

  // Stamp page footers and assemble PDF
  const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const totalPages = pages.length;

  pages.forEach((canvas, idx) => {
    const ctx = canvas.getContext('2d')!;
    ctx.strokeStyle = '#E2E8F0';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(MARGIN_X, PAGE_H - FOOTER_H + 12);
    ctx.lineTo(PAGE_W - MARGIN_X, PAGE_H - FOOTER_H + 12);
    ctx.stroke();

    ctx.direction = isAr ? 'rtl' : 'ltr';
    ctx.font = `400 17px ${BODY_FONT}`;
    ctx.fillStyle = '#64748B';
    ctx.textAlign = isAr ? 'right' : 'left';
    ctx.fillText(
      isAr
        ? 'ناصح يرشدك فقط ولا يتخذ قراراً أو يدفع بدلاً منك — حاجاتي ومحتاجاتي'
        : 'Nasih advises only and never accepts or pays on your behalf — Hagati & Mehtagati',
      isAr ? PAGE_W - MARGIN_X : MARGIN_X,
      PAGE_H - 30
    );

    ctx.textAlign = isAr ? 'left' : 'right';
    ctx.fillText(
      isAr ? `صفحة ${idx + 1} من ${totalPages}` : `Page ${idx + 1} of ${totalPages}`,
      isAr ? MARGIN_X : PAGE_W - MARGIN_X,
      PAGE_H - 30
    );

    if (idx > 0) pdf.addPage();
    const imgData = canvas.toDataURL('image/jpeg', 0.92);
    pdf.addImage(imgData, 'JPEG', 0, 0, 210, 297);
  });

  const dateStamp = new Date().toISOString().slice(0, 10);
  pdf.save(`nasih-consultation-${dateStamp}.pdf`);
}
