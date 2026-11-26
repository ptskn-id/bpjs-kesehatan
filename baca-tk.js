/*
 * Pembaca PDF "RINCIAN IURAN TENAGA KERJA" (Formulir 2a) BPJS Ketenagakerjaan.
 * Dikerjakan di browser: file TIDAK dikirim ke mana pun; yang dikirim hanya daftar NIK, nama, upah dan iuran.
 */
var BacaTK = (function () {
  // batas kolom (posisi mendatar di halaman PDF, lebar halaman 1080)
  var KOL = [['no', 10, 28], ['kpj', 28, 70], ['nik', 70, 150], ['pegawai', 150, 190], ['nama', 190, 300], ['lahir', 300, 350], ['tglPeserta', 350, 400],
    ['upah', 400, 470], ['rapel', 470, 530], ['jkk', 530, 585], ['jkm', 585, 640], ['jhtP', 640, 700], ['jhtK', 700, 760], ['jpP', 760, 820], ['jpK', 820, 880],
    ['jkpP', 880, 940], ['jkpG', 940, 1000], ['total', 1000, 1080]];
  var ANGKA = { upah: 1, rapel: 1, jkk: 1, jkm: 1, jhtP: 1, jhtK: 1, jpP: 1, jpK: 1, jkpP: 1, jkpG: 1, total: 1 };
  function kol(x) { for (var i = 0; i < KOL.length; i++) if (x >= KOL[i][1] && x < KOL[i][2]) return KOL[i][0]; return ''; }
  function num(s) { var n = parseFloat(String(s).replace(/,/g, '')); return isNaN(n) ? null : n; }
  function latin(b) { var s = '', i; for (i = 0; i < b.length; i += 8192) s += String.fromCharCode.apply(null, b.subarray(i, i + 8192)); return s; }
  function keByte(s) { var b = new Uint8Array(s.length); for (var i = 0; i < s.length; i++) b[i] = s.charCodeAt(i) & 255; return b; }

  function a85(s) {
    var e = s.indexOf('~>'); if (e >= 0) s = s.slice(0, e);
    s = s.replace(/\s+/g, '').replace(/z/g, '!!!!!');
    var out = [], i, j, n, pad;
    for (i = 0; i < s.length; i += 5) {
      var g = s.slice(i, i + 5); pad = 5 - g.length; while (g.length < 5) g += 'u';
      n = 0; for (j = 0; j < 5; j++) n = n * 85 + (g.charCodeAt(j) - 33);
      var b = [Math.floor(n / 16777216) % 256, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
      for (j = 0; j < 4 - pad; j++) out.push(b[j]);
    }
    return new Uint8Array(out);
  }
  // PDF dari SIPP menyisakan beberapa byte kosong di ujung data; browser menolak itu, jadi dicoba lagi sambil membuang byte ujung.
  async function kembang(b) {
    var galat;
    for (var buang = 0; buang <= 8 && buang < b.length; buang++) {
      try { return new Uint8Array(await new Response(new Blob([b.subarray(0, b.length - buang)]).stream().pipeThrough(new DecompressionStream('deflate'))).arrayBuffer()); }
      catch (e) { galat = e; }
    }
    throw new Error('Isi PDF tidak bisa dibuka (' + (galat && galat.message) + ').');
  }

  // ---------- susunan PDF ----------
  function objek(raw) {
    var out = {}, re = /(\d+) 0 obj\b/g, m;
    while ((m = re.exec(raw))) {
      var a = re.lastIndex, e = raw.indexOf('endobj', a), s = raw.indexOf('stream', a), kamus, isi = null;
      if (s >= 0 && s < e) {
        var b = s + 6; if (raw.substr(b, 2) === '\r\n') b += 2; else if (raw.charAt(b) === '\n' || raw.charAt(b) === '\r') b += 1;
        var es = raw.indexOf('endstream', b); kamus = raw.slice(a, s); isi = raw.slice(b, es); re.lastIndex = es;
      } else kamus = raw.slice(a, e);
      out[m[1]] = { kamus: kamus, isi: isi };
    }
    return out;
  }
  async function isiHalaman(raw) {
    var ob = objek(raw), urut = [], n;
    function jalan(id) {
      var d = ob[id] && ob[id].kamus; if (!d) return;
      if (/\/Type\s*\/Pages\b/.test(d)) { var k = /\/Kids\s*\[([^\]]*)\]/.exec(d), r = /(\d+) 0 R/g, x; while (k && (x = r.exec(k[1]))) jalan(x[1]); }
      else if (/\/Type\s*\/Page\b/.test(d)) urut.push(id);
    }
    for (n in ob) if (/\/Type\s*\/Pages\b/.test(ob[n].kamus) && !/\/Parent\b/.test(ob[n].kamus)) jalan(n);
    if (!urut.length) throw new Error('Halaman PDF tidak ditemukan. Pastikan ini PDF asli dari SIPP (bukan hasil scan/foto).');
    var hasil = [];
    for (var i = 0; i < urut.length; i++) {
      var c = /\/Contents\s*(\[[^\]]*\]|\d+ 0 R)/.exec(ob[urut[i]].kamus), teks = '', r2 = /(\d+) 0 R/g, y;
      while (c && (y = r2.exec(c[1]))) {
        var o = ob[y[1]]; if (!o || o.isi == null) continue;
        var f = /\/Filter\s*(\[[^\]]*\]|\/\w+)/.exec(o.kamus), fl = f ? f[1].match(/\/\w+/g) : [], data = keByte(o.isi);
        for (var z = 0; z < fl.length; z++) {
          if (fl[z] === '/ASCII85Decode') data = a85(latin(data));
          else if (fl[z] === '/FlateDecode') data = await kembang(data);
          else throw new Error('Susunan PDF ini belum dikenal aplikasi (' + fl[z] + ').');
        }
        teks += latin(data) + '\n';
      }
      hasil.push(butir(teks));
    }
    return hasil;
  }
  // ambil semua tulisan beserta posisinya
  function butir(c) {
    var out = [], x = 0, y = 0, st = [], re = /\((?:\\.|[^\\()])*\)|\[|\]|\/[^\s\/\[\]()<>]+|[-+]?\d*\.?\d+|[A-Za-z'"*]+/g, m, t;
    while ((m = re.exec(c))) {
      t = m[0];
      if (t.charAt(0) === '(') st.push({ s: t.slice(1, -1).replace(/\\([nrtbf()\\]|[0-7]{1,3})/g, function (_, q) { return /^[0-7]/.test(q) ? String.fromCharCode(parseInt(q, 8)) : ({ n: '\n', r: '\r', t: '\t', b: '\b', f: '\f' }[q] || q); }) });
      else if (/^[-+]?\d*\.?\d+$/.test(t)) st.push(parseFloat(t));
      else if (t === 'BT') { x = 0; y = 0; st = []; }
      else if (t === 'TD' || t === 'Td') { var n = st.length; if (n >= 2 && typeof st[n - 1] === 'number' && typeof st[n - 2] === 'number') { x += st[n - 2]; y += st[n - 1]; } st = []; }
      else if (t === 'Tj') { if (st.length && st[st.length - 1].s != null) out.push({ x: x, y: y, s: st[st.length - 1].s }); st = []; }
      else if (t === 'Tm' || t === 'TJ' || t === "'" || t === '"' || t === 'T*') throw new Error('Susunan PDF ini belum dikenal aplikasi (' + t + ').');
      else if (t.charAt(0) === '/' || t === '[' || t === ']') { /* nama font dsb. */ }
      else st = [];
    }
    return out;
  }

  function susun(hal) {
    var out = { namaPerusahaan: '', npp: '', bulan: 0, tahun: 0, peserta: [], totalTagihan: 0, halaman: hal.length }, lain = [], i, j, h;
    for (h = 0; h < hal.length; h++) {
      var it = hal[h], baris = [];
      if (h === 0) for (i = 0; i < it.length; i++) {
        var lab = it[i].s.replace(/\s+/g, ' ').trim();
        function bawah(dx1, dx2) { return it.filter(function (q) { return q.y < it[i].y - 5 && q.y > it[i].y - 16 && q.x >= it[i].x + dx1 && q.x <= it[i].x + dx2 && q.s.trim(); }).sort(function (a, b) { return a.x - b.x; }); }
        if (lab === 'Nama Perusahaan') { var a = bawah(-10, 60); if (a[0]) out.namaPerusahaan = a[0].s.trim(); }
        if (lab === 'NPP') { var b = bawah(-10, 40); if (b[0]) out.npp = b[0].s.trim(); }
        if (lab === 'Periode Laporan') { var p = bawah(-5, 120); if (p[0]) out.bulan = parseInt(p[0].s, 10) || 0; if (p[1]) out.tahun = parseInt(p[1].s, 10) || 0; }
      }
      for (i = 0; i < it.length; i++) if (kol(it[i].x) === 'nik' && /^\d{16}$/.test(it[i].s.trim())) baris.push({ nik: it[i].s.trim(), _y: it[i].y, nama: '' });
      for (i = 0; i < it.length; i++) {
        var k = kol(it[i].x), s = it[i].s.replace(/\s+/g, ' ').trim(), r = null; if (!s) continue;
        for (j = 0; j < baris.length; j++) if (Math.abs(baris[j]._y - it[i].y) <= 2) { r = baris[j]; break; }
        if (r) {
          if (k === 'nama') r.nama = (r.nama ? r.nama + ' ' : '') + s;
          else if (ANGKA[k]) r[k] = num(s);
          else if (k && k !== 'nik') r[k] = s;
        } else if (k === 'nama') {
          var atas = null; for (j = 0; j < baris.length; j++) if (baris[j]._y - it[i].y > 2 && baris[j]._y - it[i].y < 12) atas = baris[j];
          if (atas) atas._lanjut = (atas._lanjut ? atas._lanjut + ' ' : '') + s;
        } else if (ANGKA[k] && /^[\d,]+\.\d\d$/.test(s)) lain.push({ k: k, v: num(s), h: h });
      }
      for (j = 0; j < baris.length; j++) { if (baris[j]._lanjut) baris[j].nama = (baris[j].nama + ' ' + baris[j]._lanjut).trim(); delete baris[j]._lanjut; delete baris[j]._y; out.peserta.push(baris[j]); }
    }
    if (!out.peserta.length) throw new Error('Tidak ada daftar tenaga kerja di PDF ini. Pastikan ini PDF RINCIAN IURAN TENAGA KERJA dari SIPP.');
    var jumlah = 0, urutNo = true;
    out.peserta.forEach(function (p, idx) {
      ['upah', 'jkk', 'jkm', 'jhtP', 'jhtK', 'jpP', 'jpK', 'total'].forEach(function (f) { if (typeof p[f] !== 'number') throw new Error('Baris "' + (p.nama || p.nik) + '" di PDF tidak lengkap (kolom ' + f + ' tidak terbaca).'); });
      if (!p.nama) throw new Error('Nama untuk NIK ' + p.nik + ' tidak terbaca dari PDF.');
      p.jkp = (p.jkpP || 0) + (p.jkpG || 0); p.rapel = p.rapel || 0; jumlah += p.total;
      if (parseInt(p.no, 10) !== idx + 1) urutNo = false;
    });
    if (!urutNo) throw new Error('Nomor urut di PDF tidak berurutan; ada baris yang tidak terbaca. Jangan dipakai, kabari pembuat aplikasi.');
    lain.forEach(function (q) { if (q.k === 'total' && q.v > out.totalTagihan) out.totalTagihan = q.v; });
    if (!out.totalTagihan) out.totalTagihan = Math.round(jumlah);
    if (Math.abs(out.totalTagihan - jumlah) > 1) throw new Error('Jumlah iuran per orang (' + jumlah.toFixed(2) + ') tidak sama dengan total di PDF (' + out.totalTagihan + '). PDF tidak terbaca lengkap.');
    return out;
  }
  async function baca(buf) {
    var b = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
    if (latin(b.subarray(0, 5)) !== '%PDF-') throw new Error('File ini bukan PDF. Untuk BPJS Ketenagakerjaan unggah PDF RINCIAN IURAN TENAGA KERJA.');
    var raw = latin(b);
    if (/\/Encrypt\b/.test(raw)) throw new Error('PDF ini terkunci password. Simpan ulang tanpa password lalu unggah lagi.');
    return susun(await isiHalaman(raw));
  }
  return { baca: baca };
})();
