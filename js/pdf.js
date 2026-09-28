// Text lines of a PDF, read on the phone with pdf.js (vendor/pdfjs, cached
// for offline). The file is never uploaded anywhere.

let carregando = null;

function carregar() {
  if (window.pdfjsLib) return Promise.resolve(window.pdfjsLib);
  if (!carregando) {
    carregando = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = 'vendor/pdfjs/pdf.min.js';
      s.onload = () => {
        window.pdfjsLib.GlobalWorkerOptions.workerSrc = 'vendor/pdfjs/pdf.worker.min.js';
        resolve(window.pdfjsLib);
      };
      s.onerror = () => { carregando = null; reject(new Error('Não consegui abrir o leitor de PDF.')); };
      document.head.appendChild(s);
    });
  }
  return carregando;
}

export class SenhaNecessaria extends Error {
  constructor(errada) { super(errada ? 'Senha errada.' : 'Este PDF tem senha.'); this.errada = errada; }
}

// Groups the words of each page into lines (same height), left to right.
// A wide gap between words becomes a double space, which helps the reader.
export async function linhasDoPdf(file, senha) {
  const pdfjs = await carregar();
  const data = new Uint8Array(await file.arrayBuffer());
  let doc;
  try {
    doc = await pdfjs.getDocument({ data, password: senha || undefined, isEvalSupported: false }).promise;
  } catch (e) {
    if (e?.name === 'PasswordException') throw new SenhaNecessaria(e.code === 2);
    throw new Error('Não consegui ler este arquivo como PDF.');
  }
  const linhas = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    const tc = await page.getTextContent();
    const porY = new Map();
    for (const it of tc.items) {
      if (!it.str || !it.str.trim()) continue;
      const y = Math.round(it.transform[5] / 2.5);
      if (!porY.has(y)) porY.set(y, []);
      porY.get(y).push({ x: it.transform[4], w: it.width || 0, s: it.str });
    }
    const ys = [...porY.keys()].sort((a, b) => b - a);
    for (const y of ys) {
      const parts = porY.get(y).sort((a, b) => a.x - b.x);
      let line = '';
      let fim = null;
      for (const q of parts) {
        if (fim != null) line += q.x - fim > 12 ? '   ' : (q.x - fim > 1 ? ' ' : '');
        line += q.s;
        fim = q.x + q.w;
      }
      linhas.push(line.replace(/\s+$/, ''));
    }
  }
  return { linhas, paginas: doc.numPages };
}
