/*
 * Pembaca file "RINCIAN IURAN" BPJS Kesehatan (.xlsx, terkunci password atau tidak).
 * Semua dikerjakan di browser: file dan password TIDAK dikirim ke mana pun; yang dikirim hanya daftar nama + premi.
 */
var BacaIuran = (function () {
  var subtle = (window.crypto || {}).subtle;
  function u8(x) { return x instanceof Uint8Array ? x : new Uint8Array(x); }
  function gabung(a, b) { var o = new Uint8Array(a.length + b.length); o.set(a, 0); o.set(b, a.length); return o; }
  function b64(s) { var t = atob(s), o = new Uint8Array(t.length); for (var i = 0; i < t.length; i++) o[i] = t.charCodeAt(i); return o; }
  function le32(n) { return new Uint8Array([n & 255, (n >>> 8) & 255, (n >>> 16) & 255, (n >>> 24) & 255]); }
  function sama(a, b) { if (a.length !== b.length) return false; for (var i = 0; i < a.length; i++) if (a[i] !== b[i]) return false; return true; }
  function utf8(b) { return new TextDecoder('utf-8').decode(b); }

  // ---------- wadah file terkunci (Compound File) ----------
  function aliranCfb(b) {
    var dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
    var ss = 1 << dv.getUint16(30, true), mss = 1 << dv.getUint16(32, true);
    var nfat = dv.getUint32(44, true), dirAwal = dv.getUint32(48, true), batas = dv.getUint32(56, true), miniFat0 = dv.getUint32(60, true), difat0 = dv.getUint32(68, true), ndifat = dv.getUint32(72, true);
    function sek(n) { return b.subarray((n + 1) * ss, (n + 2) * ss); }
    function u32s(x) { var d = new DataView(x.buffer, x.byteOffset, x.byteLength), o = []; for (var i = 0; i + 4 <= x.length; i += 4) o.push(d.getUint32(i, true)); return o; }
    var difat = [], i;
    for (i = 0; i < 109; i++) difat.push(dv.getUint32(76 + i * 4, true));
    var d = difat0;
    while (d < 0xFFFFFFFA && ndifat-- > 0) { var e = u32s(sek(d)); d = e.pop(); difat = difat.concat(e); }
    var fat = [];
    for (i = 0; i < nfat; i++) if (difat[i] < 0xFFFFFFFA) fat = fat.concat(u32s(sek(difat[i])));
    function rantai(s, tbl) { var o = []; while (s < 0xFFFFFFFA && o.length < 1e6) { o.push(s); s = tbl[s]; } return o; }
    function susun(list, ambil) { var n = 0, k; list.forEach(function (s) { n += ambil(s).length; }); var o = new Uint8Array(n), p = 0; list.forEach(function (s) { k = ambil(s); o.set(k, p); p += k.length; }); return o; }
    var dir = susun(rantai(dirAwal, fat), sek), dd = new DataView(dir.buffer), ent = [];
    for (i = 0; i + 128 <= dir.length; i += 128) {
      var nl = dd.getUint16(i + 64, true); if (nl < 2) continue;
      var nama = ''; for (var c = 0; c < nl - 2; c += 2) nama += String.fromCharCode(dd.getUint16(i + c, true));
      ent.push({ nama: nama, tipe: dir[i + 66], awal: dd.getUint32(i + 116, true), ukuran: dd.getUint32(i + 120, true) });
    }
    var akar = ent.filter(function (x) { return x.tipe === 5; })[0];
    var mini = susun(rantai(akar.awal, fat), sek), mfat = [];
    rantai(miniFat0, fat).forEach(function (s) { mfat = mfat.concat(u32s(sek(s))); });
    var out = {};
    ent.forEach(function (x) {
      if (x.tipe !== 2) return;
      var data = x.ukuran < batas ? susun(rantai(x.awal, mfat), function (s) { return mini.subarray(s * mss, (s + 1) * mss); }) : susun(rantai(x.awal, fat), sek);
      out[x.nama] = data.subarray(0, x.ukuran);
    });
    return out;
  }

  // ---------- buka kunci (enkripsi "agile" Office 2010+) ----------
  async function aesCbc(kunci, iv, data) {
    var key = await subtle.importKey('raw', kunci, { name: 'AES-CBC' }, false, ['encrypt', 'decrypt']);
    var ekor = new Uint8Array(await subtle.encrypt({ name: 'AES-CBC', iv: data.slice(data.length - 16) }, key, new Uint8Array(0)));
    return new Uint8Array(await subtle.decrypt({ name: 'AES-CBC', iv: iv }, key, gabung(data, ekor)));
  }
  function namaHash(a) { a = String(a).toUpperCase().replace('-', ''); return { SHA1: 'SHA-1', SHA256: 'SHA-256', SHA384: 'SHA-384', SHA512: 'SHA-512' }[a]; }
  async function bukaKunci(buf, password, kemajuan) {
    var b = u8(buf);
    if (b[0] === 0x50 && b[1] === 0x4B) return b;                    // tidak terkunci
    if (!(b[0] === 0xD0 && b[1] === 0xCF)) throw new Error('File ini bukan file Excel (.xlsx).');
    if (!subtle) throw new Error('Browser ini tidak bisa membuka file terkunci. Pakai Chrome atau Edge terbaru.');
    if (!password) throw new Error('File ini terkunci. Isi password file dulu.');
    var st = aliranCfb(b), info = st['EncryptionInfo'], pkg = st['EncryptedPackage'];
    if (!info || !pkg) throw new Error('File ini berformat Excel lama (.xls) atau rusak. Minta file .xlsx.');
    if (!(info[0] === 4 && info[2] === 4)) throw new Error('Jenis kunci file ini tidak didukung. Buka di Excel, hapus password-nya, simpan, lalu unggah lagi.');
    var xml = new DOMParser().parseFromString(utf8(info.subarray(8)), 'application/xml');
    function el(n) { var a = xml.getElementsByTagName('*'); for (var i = 0; i < a.length; i++) if (a[i].localName === n) return a[i]; throw new Error('Info kunci tidak lengkap.'); }
    var kd = el('keyData'), ek = el('encryptedKey'), alg = namaHash(ek.getAttribute('hashAlgorithm')), algData = namaHash(kd.getAttribute('hashAlgorithm'));
    if (!alg || !algData || ek.getAttribute('cipherAlgorithm') !== 'AES') throw new Error('Jenis kunci file ini tidak didukung.');
    var garam = b64(ek.getAttribute('saltValue')), putar = +ek.getAttribute('spinCount'), kb = +ek.getAttribute('keyBits') / 8;
    var pw = new Uint8Array(password.length * 2); for (var i = 0; i < password.length; i++) { pw[i * 2] = password.charCodeAt(i) & 255; pw[i * 2 + 1] = password.charCodeAt(i) >>> 8; }
    async function H(x, a) { return new Uint8Array(await subtle.digest(a || alg, x)); }
    var h = await H(gabung(garam, pw)), tmp = new Uint8Array(4 + h.length);
    for (i = 0; i < putar; i++) {
      tmp[0] = i & 255; tmp[1] = (i >>> 8) & 255; tmp[2] = (i >>> 16) & 255; tmp[3] = (i >>> 24) & 255; tmp.set(h, 4);
      h = new Uint8Array(await subtle.digest(alg, tmp));
      if (kemajuan && i % 5000 === 0) kemajuan(Math.round(i * 100 / putar));
    }
    async function kunciBlok(hex) { var blk = new Uint8Array(hex.match(/../g).map(function (x) { return parseInt(x, 16); })); var k = await H(gabung(h, blk)); return pas(k, kb); }
    function pas(x, n) { var o = new Uint8Array(n).fill(0x36); o.set(x.subarray(0, n)); return o; }
    var iv = pas(garam, 16);
    var vIn = (await aesCbc(await kunciBlok('fea7d2763b4b9e79'), iv, b64(ek.getAttribute('encryptedVerifierHashInput')))).subarray(0, +ek.getAttribute('saltSize'));
    var vHash = (await aesCbc(await kunciBlok('d7aa0f6d3061344e'), iv, b64(ek.getAttribute('encryptedVerifierHashValue')))).subarray(0, +ek.getAttribute('hashSize'));
    if (!sama(await H(vIn), vHash)) throw new Error('Password file salah.');
    var rahasia = (await aesCbc(await kunciBlok('146e0be7abacd0d6'), iv, b64(ek.getAttribute('encryptedKeyValue')))).subarray(0, kb);
    var garamData = b64(kd.getAttribute('saltValue')), ukuran = new DataView(pkg.buffer, pkg.byteOffset, 8).getUint32(0, true), isi = pkg.subarray(8), out = new Uint8Array(isi.length), n = 0;
    for (var off = 0; off < isi.length; off += 4096, n++) {
      var bagian = isi.subarray(off, Math.min(off + 4096, isi.length)); bagian = bagian.subarray(0, bagian.length - bagian.length % 16);
      if (!bagian.length) break;
      out.set(await aesCbc(rahasia, pas(await H(gabung(garamData, le32(n)), algData), 16), bagian), off);
    }
    return out.subarray(0, ukuran);
  }

  // ---------- baca isi .xlsx ----------
  async function kembang(data) {
    var s = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    return new Uint8Array(await new Response(s).arrayBuffer());
  }
  async function bukaZip(b) {
    var dv = new DataView(b.buffer, b.byteOffset, b.byteLength), p = b.length - 22;
    while (p >= 0 && dv.getUint32(p, true) !== 0x06054b50) p--;
    if (p < 0) throw new Error('File Excel rusak (tidak bisa dibuka).');
    var n = dv.getUint16(p + 10, true), q = dv.getUint32(p + 16, true), out = {};
    for (var i = 0; i < n; i++) {
      if (dv.getUint32(q, true) !== 0x02014b50) break;
      var cara = dv.getUint16(q + 10, true), uk = dv.getUint32(q + 20, true), nl = dv.getUint16(q + 28, true), xl = dv.getUint16(q + 30, true), cl = dv.getUint16(q + 32, true), lok = dv.getUint32(q + 42, true);
      var nama = utf8(b.subarray(q + 46, q + 46 + nl)), awal = lok + 30 + dv.getUint16(lok + 26, true) + dv.getUint16(lok + 28, true), data = b.subarray(awal, awal + uk);
      out[nama] = cara === 0 ? data : await kembang(data);
      q += 46 + nl + xl + cl;
    }
    return out;
  }
  function kolomKe(ref) { var m = /^([A-Z]+)/.exec(ref), n = 0; for (var i = 0; i < m[1].length; i++) n = n * 26 + (m[1].charCodeAt(i) - 64); return n - 1; }
  async function bacaXlsx(zipBytes) {
    var z = await bukaZip(zipBytes);
    function xml(n) { if (!z[n]) throw new Error('Bagian "' + n + '" tidak ada di file Excel.'); return new DOMParser().parseFromString(utf8(z[n]), 'application/xml'); }
    var teks = [];
    if (z['xl/sharedStrings.xml']) Array.prototype.forEach.call(xml('xl/sharedStrings.xml').getElementsByTagName('si'), function (si) {
      var s = ''; Array.prototype.forEach.call(si.getElementsByTagName('t'), function (t) { if (t.parentNode.localName !== 'rPh') s += t.textContent; }); teks.push(s);
    });
    var rel = {}; Array.prototype.forEach.call(xml('xl/_rels/workbook.xml.rels').getElementsByTagName('Relationship'), function (r) { rel[r.getAttribute('Id')] = r.getAttribute('Target'); });
    var out = [];
    Array.prototype.forEach.call(xml('xl/workbook.xml').getElementsByTagName('sheet'), function (sh) {
      var tgt = rel[sh.getAttribute('r:id')] || ''; tgt = tgt.charAt(0) === '/' ? tgt.slice(1) : 'xl/' + tgt;
      var baris = [];
      Array.prototype.forEach.call(xml(tgt).getElementsByTagName('row'), function (row) {
        var r = +row.getAttribute('r') - 1, isi = [];
        Array.prototype.forEach.call(row.getElementsByTagName('c'), function (c) {
          var t = c.getAttribute('t'), v = c.getElementsByTagName('v')[0], nilai;
          if (t === 'inlineStr') { nilai = ''; Array.prototype.forEach.call(c.getElementsByTagName('t'), function (x) { nilai += x.textContent; }); }
          else if (!v) nilai = '';
          else if (t === 's') nilai = teks[+v.textContent];
          else if (t === 'str' || t === 'e' || t === 'b') nilai = v.textContent;
          else nilai = Number(v.textContent);
          isi[kolomKe(c.getAttribute('r'))] = nilai;
        });
        baris[r] = isi;
      });
      out.push({ nama: sh.getAttribute('name'), baris: baris });
    });
    return out;
  }

  // ---------- ambil data iuran ----------
  function rapi(x) { return x == null ? '' : String(x).replace(/\s+/g, ' ').replace(/^ | $/g, ''); }
  function susunIuran(lembar) {
    var out = { namaBU: '', kodeBU: '', noRegister: '', peserta: [], tambahan: [], totalPremi: 0, jumlahKeluarga: 0, lembar: [] };
    lembar.forEach(function (sh) {
      var jd = -1, c = {}, r, x;
      for (r = 0; r < Math.min(sh.baris.length, 30); r++) {
        x = sh.baris[r] || [];
        var a = rapi(x[0]).toUpperCase();
        if (a === 'NAMA BU' && !out.namaBU) out.namaBU = rapi(x[1]);
        if (a === 'KODE BU' && !out.kodeBU) out.kodeBU = rapi(x[1]);
        if (a === 'NO REGISTER' && !out.noRegister) out.noRegister = rapi(x[1]);
        var h = x.map(function (y) { return rapi(y).toUpperCase(); });
        if (h.indexOf('NAMA') >= 0 && h.indexOf('PREMI') >= 0 && h.indexOf('HUBUNGAN KELUARGA') >= 0) {
          jd = r; c = { pekerja: h.indexOf('NO JKN PEKERJA'), jkn: h.indexOf('NO JKN PESERTA'), nama: h.indexOf('NAMA'), hub: h.indexOf('HUBUNGAN KELUARGA'), premi: h.indexOf('PREMI') }; break;
        }
      }
      if (jd < 0) return;
      if (c.pekerja < 0 || c.jkn < 0) throw new Error('Kolom No JKN tidak ada di sheet "' + sh.nama + '". Susunan file iuran berubah.');
      var n = 0;
      for (r = jd + 1; r < sh.baris.length; r++) {
        x = sh.baris[r] || [];
        var hub = rapi(x[c.hub]).toUpperCase(), nama = rapi(x[c.nama]); if (!hub || !nama) continue;
        var premi = typeof x[c.premi] === 'number' ? x[c.premi] : Number(String(x[c.premi]).replace(/[^0-9.\-]/g, '')) || 0;
        out.totalPremi += premi; n++;
        if (hub === 'PESERTA') out.peserta.push({ jkn: rapi(x[c.jkn]), nama: nama, premi: premi });
        else if (hub === 'TAMBAHAN') out.tambahan.push({ jknPekerja: rapi(x[c.pekerja]), nama: nama, premi: premi });
        else { out.jumlahKeluarga++; if (premi) throw new Error('"' + nama + '" (' + hub + ') punya premi ' + premi + ' di file iuran. Jenis baris ini belum dikenal aplikasi.'); }
      }
      out.lembar.push(sh.nama + ' (' + n + ' baris)');
    });
    if (!out.peserta.length) throw new Error('Tidak ada baris PESERTA di file ini. Pastikan ini file RINCIAN IURAN dari BPJS Kesehatan.');
    return out;
  }
  async function baca(buf, password, kemajuan) { return susunIuran(await bacaXlsx(await bukaKunci(buf, password, kemajuan))); }
  return { baca: baca, bukaKunci: bukaKunci, bacaXlsx: bacaXlsx, susunIuran: susunIuran };
})();
