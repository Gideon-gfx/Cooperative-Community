interface CaptureOptions { format?: 'png' | 'jpg'; quality?: number }

export async function captureRef(target: unknown, options: CaptureOptions = {}): Promise<string> {
  const element = target as HTMLElement | null;
  const svg = element?.querySelector('svg');
  if (!svg) throw new Error('Could not capture the signature.');

  const bounds = svg.getBoundingClientRect();
  const width = Math.max(1, Math.ceil(bounds.width));
  const height = Math.max(1, Math.ceil(bounds.height));
  const clone = svg.cloneNode(true) as SVGSVGElement;
  clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  clone.setAttribute('width', String(width));
  clone.setAttribute('height', String(height));
  const source = new Blob([new XMLSerializer().serializeToString(clone)], { type: 'image/svg+xml;charset=utf-8' });
  const sourceUrl = URL.createObjectURL(source);

  try {
    const image = new Image();
    image.src = sourceUrl;
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error('Could not render the signature.'));
    });

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Could not prepare the signature image.');
    context.drawImage(image, 0, 0, width, height);
    return canvas.toDataURL(options.format === 'jpg' ? 'image/jpeg' : 'image/png', options.quality ?? 1);
  } finally {
    URL.revokeObjectURL(sourceUrl);
  }
}
