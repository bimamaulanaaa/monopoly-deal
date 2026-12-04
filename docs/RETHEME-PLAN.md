# Rencana Implementasi — Re-theme "Politik Dinasti" + Jalur App Store

**Repo:** `/Users/bimamaulana/projects/deal-cards` · **Status terverifikasi hari ini:** `npx vitest run` → 7 files, **198 passed**, 1 skipped.

> Catatan bahasa: penjelasan dalam Bahasa Indonesia, istilah teknis, nomor pasal, dan path file tetap asli.

---

## 1. What we are building

Kita mengambil game kartu yang sudah jadi dan sudah deployed, lalu mengganti **seluruh lapisan makna di atas mesin yang tidak berubah sama sekori**. Mekaniknya tetap: kumpulkan 3 set properti lengkap, 106 kartu, rent, action, wild. Yang berubah: apa yang *diwakili* oleh set properti itu. Sekarang set properti mewakili distrik kota fiktif; setelah re-theme, set properti mewakili **tangga administratif sebuah republik rekaan** — dari kampung sampai Ring Satu — dan yang kamu kumpulkan bukan tanah, tapi wilayah kekuasaan yang dikonsolidasi satu keluarga. Rent menjadi **setoran**: pembayaran rutin yang mengalir ke atas dari siapa pun yang lewat. Wild card menjadi **kerabat** — ini hadiah desain terbesar dari tema ini, karena wild card secara mekanis adalah kartu yang "cocok di dua keluarga sekaligus", yang persis merupakan tuduhan yang sebenarnya dilontarkan kritik politik dinasti. Tidak ada satu baris pun rules engine yang perlu disentuh untuk itu.

**Design stance: fictional archetypes, satir terhadap sistem — bukan karikatur orang.** Ini bukan versi lunak dari satir yang sebenarnya; ini **bentuk kanonik satir politik Indonesia**. Panji Koming bertahan 27 tahun Orde Baru justru karena semuanya dikostumi Majapahit — displaced-setting satire adalah form asli di sini, dan pembaca Indonesia fasih membacanya. Ada dua alasan tambahan yang lebih keras. Pertama, **argumen tandingan terkuat terhadap tema ini adalah argumen hak asasi**: MK membatalkan larangan dinasti lewat Putusan 33/PUU-XIII/2015 karena mendiskualifikasi warga negara atas dasar garis keturunan itu sendiri diskriminatif. Deck yang premisnya "punya hubungan keluarga = kejahatan" sedang berargumen melawan posisi HAM, bukan melawan korupsi. Jadi yang kita satirkan adalah **mekanismenya** — beli surat rekomendasi, ordal, tangkap anggaran, wasitnya kerabat — bukan fakta punya kerabat. Itu juga framing yang dipakai ICW dan Perludem sendiri. Kedua, secara hukum dan secara App Store, **archetype fiktif bukan pilihan gaya, itu syarat kepatuhan**: Apple Guideline 1.1.2 melarang game yang musuhnya adalah "real government or any other real entity", dan hukum Indonesia menghukum penggambaran yang *bisa diidentifikasi* meski namanya dihapus. Satu keputusan desain menutup dua pintu risiko sekaligus.

---

## 2. The decision you need from the user, up front

Ada **lima** keputusan yang hanya kamu yang bisa ambil. Sisanya bisa saya jalankan.

### D1 — Arah penamaan set properti

| Opsi | Bentuk | Sepuluh slot |
|---|---|---|
| **A. "Tangga Kuasa"** | Peta administratif republik rekaan, menanjak | Kampung → Kelurahan → Pasar Induk → Kecamatan → Kabupaten → Kota → Provinsi → **Ring Satu** (+ Jalur Suara, Keran Negara) |
| **B. "Mesin Kuasa"** | Organ yang harus direbut | Basis Gang → Pasar → Ormas → Proyek → Media → Kampus → Bisnis → **Partai** (+ Jalur Restu, Dua Keran) |

**Rekomendasi: A.** Empat alasan. (1) Rent artinya "apa yang diambil sebuah tempat dari siapa pun yang lewat" — itu masih masuk akal untuk tempat, jadi kabur untuk "rent dari sebuah media". (2) Tabel rent di `src/game/deck.ts` sudah mengkodekan tanjakan (brown `[1,2]` → darkBlue `[3,8]`); urutan nilai A menjelaskan dirinya sendiri dalam satu pandang, B butuh satu paragraf untuk menjelaskan kenapa partai mengalahkan media. (3) Satirnya **adalah** tanjakannya: menonton satu pemain naik dari Kampung ke Ring Satu dalam 20 menit, dan menang dengan memegang tiga tingkat pemerintahan sekaligus. (4) Toponimi rekaan di republik rekaan adalah pertahanan paling bersih di bawah Apple 1.1.1 **dan** hukum pencemaran nama baik Indonesia; B menunjuk sektor nyata yang hidup (Ormas, Kampus, Media). Memilih A tidak kehilangan apa-apa — bagian terbaik B dicangkokkan sebagai lapisan wild dan action.

### D2 — Nama aplikasi

`Deal Cards` harus mati. Tiga kandidat:

- **"Trah"** — pendek, ownable, tepat. ⚠️ tapi kata ini ada di daftar istilah yang riset **belum verifikasi**, dan opaque untuk non-Indonesia.
- **"Republik Sanak"** — jelas, lucu, dan langsung mengumumkan bahwa republiknya fiktif.
- Bilingual: **"Trah — Dynasty Card Game"**.

**Rekomendasi: "Republik Sanak"**, subtitle App Store `A Political Dynasty Card Game`. Alasannya bukan estetika: nama yang mengandung kata "Republik [rekaan]" melakukan pekerjaan kepatuhan di setiap tempat nama itu muncul — icon, listing, review notes. Itu framing device yang lebih murah daripada disclaimer mana pun.

### D3 — Seberapa jauh satirnya didorong

Tiga kartu adalah tuas seluruh nada deck:

| Kartu | Pilihan **Tajam** | Pilihan **Aman** |
|---|---|---|
| `dealBreaker` (ambil satu set lengkap) | **Mahkamah Keluarga** — "Putusan bulat. Hakimnya masih famili." | **Caplok Wilayah** |
| `justSayNo` (batalkan aksi, bisa berantai) | **"HOAKS!"** | **Kebal Hukum** |
| `debtCollector` (tagih satu orang saja) | **Audit Dadakan** — "Tim audit datang. Ke satu orang saja." | (sama, ini sudah aman) |

**Rekomendasi: menengah.** Ambil `Audit Dadakan` dan `"HOAKS!"` (keduanya mengkritik mekanisme, tak ada instansi yang bisa mengadu setelah MK 282), tapi **pakai `Caplok Wilayah`, bukan `Mahkamah Keluarga`**. Alasannya: lelucon ipar-jadi-wasit adalah lelucon paling tajam yang tersedia **dan sekaligus yang paling mudah diidentifikasi**, karena instansi terkenalnya cuma ada satu. Itu satu-satunya kartu di deck yang memetakan 1:1 ke satu peristiwa dan satu orang hidup. Simpan versi tajamnya sebagai naskah cadangan; jangan kirimkan di v1.

### D4 — App Store: sekarang, nanti, atau tidak sama sekali?

Ini keputusan terbesar dan jawabannya mengandung fakta yang tidak enak: **Apple menerbitkan nama hukum asli kamu sebagai seller** untuk enrollment individu. Alias, nickname, dan d/b/a tidak diterima. Jadi mengirim satir politik Indonesia ke App Store sebagai individu = menempelkan nama aslimu, secara permanen dan publik, ke produk satir politik — menyerahkan sasaran siap pakai ke setiap kanal pengaduan, termasuk yang **delik biasa** yang tidak butuh korban.

| Opsi | Konsekuensi |
|---|---|
| **a. Web saja** | Nol paparan App Store. Tetap kena kewajiban PSE/Komdigi. Nama bisa lebih tersembunyi. Distribusi lebih lemah. |
| **b. Web dulu → iOS setelah rantai kepatuhan selesai** | Rekomendasi. Lihat §4. |
| **c. Langsung iOS** | Rantai NPWP→NIB→PSE→IGRS belum ada, konten belum di-playtest, pengacara belum baca. Menggabungkan dua kegagalan jadi satu. |
| **d. PT Perorangan lalu enroll sebagai organisasi** | ⚠️ **Ini bukan anonimitas.** PT Perorangan adalah aktivitas usaha, jadi status DSA trader menjadi pasti, bukan terhindar — dan PT Perorangan punya satu pendiri bernama yang tercatat di AHU/OSS. Yang kamu dapat adalah alamat perusahaan menggantikan alamat rumah. Itu saja. |

**Rekomendasi: (b).** Lihat verdict lengkap di §4.

### D5 — Distribusi EU: ya atau tidak?

Developer yang menghasilkan uang lewat App Store = trader, tanpa peduli ukurannya. Alamat, nomor telepon, dan email **ditampilkan publik** di halaman produk EU. Apple menghapus 135.000+ app karena tidak melengkapi data ini.

**Rekomendasi: exclude EU di launch.** Tapi perhatikan koreksi verifier: **deklarasi trader tetap wajib bahkan kalau kamu tidak distribusi ke EU**, dan Apple memblokir submission sampai deklarasinya ada. Jadi ini tidak bisa ditunda lewat tanggal submission pertama — yang hilang hanya tampilan publiknya. Catatan tambahan: alamat P.O. box **diterima untuk field trader DSA**, tapi **tidak diterima untuk alamat enrollment** Apple.

---

## 3. Legal position — pakai ini sebagai checklist saat menulis nama kartu

> Ini penilaian risiko, bukan nasihat hukum. Sewa pengacara pidana Indonesia (rujukan: LBH Jakarta, LBH Pers, ICJR) untuk membaca daftar 106 kartu final sebelum submit.

### 3.1 Yang berubah, dan koreksi penting dari verifier

Tiga hal yang sebelumnya paling mengancam game ini sekarang sudah mati atau terkunci:

- **KUHP Pasal 240 & 241** (menghina pemerintah / lembaga negara) — **DICABUT TOTAL** oleh **MK 282/PUU-XXIII/2025, 28 Agustus 2026**. Alasan MK: lembaga negara "tidak punya kapasitas emosional". Tidak ada penggantinya. Ini pengurangan risiko besar dan langsung untuk satir yang menyasar institusi.
- **KUHP Pasal 218/219** (menghina Presiden/Wapres) — tetap berlaku, tapi **MK 275/PUU-XXIII/2025, 12 Agustus 2026** membuat Pasal 220(1) inkonstitusional bersyarat: hanya Presiden dan/atau Wapres **sendiri** yang boleh mengadu.
- **UU ITE Pasal 27A** (pencemaran elektronik) — **MK 105/PUU-XXII/2024, 29 April 2025** mempersempit "orang lain" jadi **orang perseorangan saja**, tegas mengecualikan lembaga pemerintah, korporasi, profesi, jabatan, dan kelompok identitas. Partai atau kementerian tidak punya legal standing.

**⚠️ Dua koreksi verifier yang harus kamu percayai, karena keduanya membalik kesimpulan riset awal:**

1. **Gerbang Pasal 220 TIDAK terbukti bekerja.** Riset awal menyebut kasus Tiyo Ardianto sebagai bukti "mekanisme aduan bekerja". Verifier memeriksa dan menemukan sebaliknya: **Garda Prabowo — pihak ketiga tanpa legal standing — mengadu ke Bareskrim pada 18 Juni 2026 dengan menyebut Pasal 218(1), dan Bareskrim menerimanya.** Yang menutup perkara bukan penolakan polisi, melainkan **Presiden memaafkan Tiyo secara pribadi dan Garda Prabowo menarik aduannya** pada Juli 2026. Jadi satu-satunya data point yang ada justru menunjukkan pihak ketiga berhasil masuk, dan yang menyelamatkan adalah belas kasih, bukan aturan. Jangan bangun model risiko di atas gerbang ini.
2. **Simbol negara BUKAN bahaya nomor satu.** Riset awal memberi peringkat tertinggi pada UU 24/2009 Pasal 68/69 (5 tahun). Verifier menemukan **pasal-pasal itu sudah dicabut** oleh **KUHP Pasal 622(1) huruf u** sejak 2 Januari 2026. Penggantinya jauh lebih ringan: **KUHP Pasal 236** (mencoret/merusak lambang negara, 3 tahun, **dengan unsur niat khusus** untuk menodai/menghina) dan **KUHP Pasal 237(b)** (membuat lambang yang sama atau *menyerupai* lambang negara — **denda Kategori II saja, tanpa penjara**, sekitar Rp10 juta). Aturan "jangan pakai Garuda" tetap kita jalankan, tapi bukan karena ini bahaya terbesar.

Catatan metodologis dari verifier yang harus diteruskan ke pengacara: riset awal bekerja dari teks UU 1/2023 yang **belum diamandemen**, dan melewatkan **UU 1/2026 (Penyesuaian Pidana)** yang mengubah 55 hal di KUHP pada hari KUHP itu mulai berlaku. Teks konsolidasi resmi bisa diunduh bebas di `peraturan.bpk.go.id/Download/287456`.

### 3.2 Checklist konten — jalankan ini di setiap nama kartu dan setiap aset seni

**❌ NOL TOLERANSI — tidak boleh muncul di manapun (kartu, art, icon, screenshot, store copy, marketing):**

| # | Larangan | Dasar |
|---|---|---|
| 1 | Agama apa pun: kyai, ulama, ormas keagamaan, masjid/gereja/pura, ibadah, haji, pesantren | **KUHP Pasal 301 = 5 TAHUN** (penyebaran kebencian agama lewat teknologi informasi — ini pasal tertinggi yang relevan di seluruh daftar). Pasal 300 = 3 tahun. Preseden: **Roy Suryo divonis lewat pintu agama, bukan pintu penghinaan presiden** — dan verifier mencatat **hukumannya justru ditambah di banding** (PT DKI menambah denda Rp150 juta subsidiair 2 bulan). Preseden: material Pandji soal NU/Muhammadiyah hampir menenggelamkannya, sementara material soal Presiden/Wapres/Polri lolos. |
| 2 | Polri, Brimob, TNI — tidak ada kartu polisi, tidak ada kartu tentara | Bukan alasan hukum. **Sukatani dipaksa minta maaf di depan kamera tanpa satu pun tuntutan diajukan.** Tekanan ekstra-legal tidak bisa diprediksi analisis hukum apa pun. |
| 3 | SARA: ras, kebangsaan, suku, warna kulit, jenis kelamin, disabilitas | **KUHP Pasal 242** (3 thn, **delik biasa**) & **Pasal 243** (4 thn, khusus penyebaran lewat teknologi informasi, dan daftarnya **memasukkan agama**). Plus **UU ITE Pasal 28(2) jo. 45A(2)** (6 thn, delik biasa, siapa pun boleh melapor). ⚠️ Status: KUHP Pasal 622(1) huruf r mencabut ITE 28(2), tapi UU 1/2024 memberlakukan ulang nomor pasalnya — **instrumen mana yang berlaku belum jelas**. Perlakukan sebagai 6 tahun sampai pengacara bilang lain. |
| 4 | Kata **"cukong"**, dan jangan gambar pemodal dengan penanda etnis Tionghoa | Hokkien-derived, garis langsung ke kekerasan 1998. Pakai **Bandar / Pemodal / Donatur Gelap / Sponsor**, digambar segenerik arketipe lain. |
| 5 | Garuda — termasuk Garuda biru "Peringatan Darurat" — dan Merah Putih | KUHP 236/237(b). **Plus koreksi verifier: KUHP Pasal 235(a) melarang penggunaan bendera untuk reklame atau iklan komersial — tanpa unsur penghinaan sama sekali.** Jadi Merah Putih **yang utuh** di screenshot store sebuah game berbayar sudah kena. Mitigasi "jangan ubah bendera" tidak menutup ini; aturannya adalah **jangan pakai sama sekali**. Pasal 239(b) sama untuk lagu kebangsaan. |
| 6 | Logo partai, lambang instansi, logo MK, nomor putusan (`90/PUU-XXI/2023` dst.) di teks kartu atau art | Apple 5.2.1 (IP pihak ketiga) + mengubah arketipe jadi entitas nyata, membuka kembali Apple 1.1.2. |
| 7 | Foto asli siapa pun, pernah | — |
| 8 | Nama tokoh nyata, DAN penggambaran tanpa nama tapi bisa dikenali | Praktik Indonesia: menghilangkan nama **bukan** pembelaan kalau penggambarannya cukup spesifik untuk mengidentifikasi. Tesnya: apakah pemain Indonesia biasa akan menyebut satu nama? |

**⚠️ Pasal yang riset awal lewatkan dan verifier temukan — ini yang membuat "satirkan mekanisme, bukan orang" jadi aturan keras, bukan preferensi:**

> **KUHP Pasal 441.** Ayat (1): pidana Pasal 433–439 **ditambah sepertiga** jika dilakukan dengan sarana teknologi informasi. Ayat (2): **ditambah sepertiga lagi** jika yang dihina adalah **Pejabat yang sedang menjalankan tugasnya yang sah**. Sebuah app yang diterbitkan dan menyindir pejabat kena **keduanya sekaligus**. Fitnah di Pasal 434 jadi sekitar **5 tahun**, bukan 3. **Pasal 442** menambah pencabutan hak sebagai pidana tambahan. Dan Pasal 433/434 justru adalah **rute substitusi** yang sudah terbukti dipakai — Tiyo Ardianto dilaporkan terpisah oleh pengacara Firdaus Oiwobo di bawah Pasal 263 dan/atau 433/434 justru karena pintu 218 tertutup.

**✅ AMAN, dan ini jantung deck-nya — satirkan MEKANISME:**

Mekanisme tidak punya pengadu yang punya legal standing. Setelah MK 282 lembaga negara tidak bisa mengadu. Setelah MK 105 institusi tidak bisa pakai ITE 27A. Yang tersisa sebagai pengadu hanyalah **orang perseorangan** — jadi selama tidak ada orang yang bisa diidentifikasi, tidak ada yang bisa memulai perkara selain lewat delik biasa (SARA dan agama), yang sudah ditutup oleh larangan 1–3 di atas.

Aman dan sudah terverifikasi penggunaannya: *ordal, titipan, mahar politik, serangan fajar* (KPK sendiri kampanye anti ini), *borong partai, koalisi gemuk, calon tunggal, kotak kosong, bancakan, bagi-bagi kursi, pokir/dana aspirasi, kardus durian, nepo baby, jual beli jabatan, OTT, Audit BPK*. **OTT dan Audit BPK aman sebagai kartu heroik** — KPK menerbitkan board game anti-korupsi sendiri (Terajana, Keranjang Bolong) dan mendukung *Politrik* buatan studio Kummara. Positioning "anti-corruption education" punya preseden domestik yang disponsori negara.

⚠️ **Istilah yang BELUM diverifikasi riset** dan harus dicek sebelum menyentuh muka kartu: *katebelece, upeti, trah, proyek mercusuar, tukar guling, ijon, sowan, restu, tikus berdasi*. Perhatikan **"trah" ada di daftar ini** — dan itu salah satu kandidat nama aplikasi (D2).

⚠️ **`restu`, `sowan`, `hajatan` punya pembacaan religius.** Kalau dipakai, art dan flavour text harus jelas sekuler. `Hajatan` = pesta pernikahan keluarga, bukan ritual keagamaan.

⚠️ **`petugas partai`** — hindari sebagai lelucon murni. PDI-P dan beberapa analis berargumen dengan iktikad baik bahwa itu istilah netral; memakainya semata sebagai hinaan berarti memihak dalam perselisihan yang masih hidup.

### 3.3 Keseimbangan politik — ini juga syarat App Store

Kalau arketipe terlihat memetakan ke satu partai atau satu keluarga, app berhenti jadi satir dan jadi materi elektoral: paparan Bawaslu kalau rilis dekat Pemilu/Pilkada, **plus** posisi yang jauh lebih lemah di App Review. Ambil bahan dari seluruh spektrum — **PDI-P, Demokrat, PAN dan PSI sama-sama rutin disebut** untuk dinamika partai-keluarga, begitu juga dinasti regional. Jangan ada kartu yang memetakan 1:1. Dan **jangan pernah jadwalkan launch dekat peristiwa politik nyata** — itu memperburuk temuan "references controversial current events" yang menenggelamkan GOP Arcade.

### 3.4 Apa yang sebenarnya terjadi kalau ada masalah

Realistic worst case bukan penjara, tapi **proses itu sendiri**: panggilan polisi, penyitaan perangkat, berbulan-bulan ketidakpastian, biaya hukum, doxxing — dari laporan yang akhirnya dicabut. Episode bendera One Piece (Juli–Agustus 2025) menghasilkan razia dan intimidasi dengan **nol penuntutan berhasil**; itu preseden paling dekat untuk "satir simbol fiktif terhadap politik Indonesia" dan hasilnya mendukung arah desain kita — sambil menunjukkan biaya pelecehannya nyata meski hukum di pihakmu. Dan tren memburuk terlepas dari perbaikan undang-undang: SAFEnet mencatat Q2 2026 naik lebih dari sepertiga year-on-year.

**Disclaimer bukan perisai.** Kalau unsur delik terpenuhi, disclaimer tidak menggugurkannya. Nilainya lebih sempit tapi tetap layak: bukti terhadap unsur "dengan sengaja", membantu di App Review, membantu di ruang opini publik. Apple menyatakan eksplisit di Guideline 1.1.6 bahwa menyebut app "for entertainment purposes" **tidak** mengatasi guideline.

**Geo-blocking tidak menghapus yurisdiksi Indonesia** atas developer yang berdomisili di Indonesia.

---

## 4. App Store reality

### Verdict: **Bisa ship — tapi belum sekarang, dan blockernya bukan Apple.**

Yang paling mungkin membunuh launch, berurutan:

**1. Regulasi Indonesia — dan ini blocker yang paling sering dilewatkan.** Verifier menemukan omission terbesar riset: **PSE bukan satu kotak centang, itu rantai.** Urutannya untuk individu:

```
NPWP → NIB Perorangan (via oss.go.id) → TD-PSE Lingkup Privat (Komdigi)
     → akun IGRS → self-classification → verifikasi reviewer IGRS → sertifikat
```

Permenkominfo 2/2024 Pasal 1 angka 3 memang memasukkan "setiap orang perseorangan" sebagai Penerbit Gim, jadi jalur ini terbuka untukmu — tapi Pasal 5 mewajibkan klasifikasi **sebelum** dipasarkan, dan Pasal 14 menyatakan game yang tidak bisa diklasifikasi "tidak dapat diiklankan dan/atau dipasarkan". IGRS punya kategori **RC (Refused Classification)** untuk konten yang melanggar hukum dan peraturan Indonesia. Deadline kepatuhan penuh: **16 Januari 2026** (bukan 24 Januari — koreksi verifier). NPWP juga bukan "urusan monetisasi nanti", ia **hulu dari NIB** yang jadi gerbang seluruh jalur IGRS.

**Dan Apple Guideline Section 5 menyambungkan dua jalur risiko ini:** "Apps must comply with all legal requirements in any location where you make them available." Artinya blokir Komdigi atau aduan pidana Indonesia **menjadi alasan penghapusan App Store yang berdiri sendiri**. Keduanya tidak paralel, keduanya berlipat.

**2. Guideline 4.2 minimum functionality.** Ini rejection pertama paling mungkin untuk app Next.js. Teks lengkapnya — verifier menemukan riset awal memotong kalimat yang paling relevan untuk game: "*If your App doesn't provide some sort of lasting entertainment value or adequate utility, it may not be accepted.*"

> **Koreksi verifier yang harus kamu percayai:** klaim bahwa *bundling* build Next.js secara lokal adalah "the single highest-leverage architectural decision" **tidak bertahan**. Kalimat rejection yang berulang di 2025–2026 ("not sufficiently different from a mobile browsing experience") muncul di build Capacitor, React Native, FlutterFlow, Bubble, **dan SwiftUI murni**. Reviewer membandingkan app yang berjalan dengan situsnya di Safari; **dari mana HTML-nya disajikan bukan tesnya.** Bundling itu perlu-ish, sama sekali tidak cukup.
>
> **Koreksi verifier kedua:** klaim "offline pass-and-play alone defeats the most common 4.2 rejection" adalah **klaim terlemah di seluruh riset**. Tidak ada di 4.2, 4.2.2, atau 4.2.3 yang menjadikan kemampuan offline sebagai kriteria lulus. PWA juga jalan offline. Argumen yang benar-benar punya dukungan adalah **native API yang tidak bisa dijangkau browser**, dan fitur native itu harus *core to the experience, not bonus features*.

Jadi rencana 4.2 yang jujur: bundle lokal **plus** APNs push untuk giliran (ini juga menggantikan polling), haptics saat kartu dijatuhkan, Game Center atau Sign in with Apple, native share sheet, tab bar native dan swipe-back, splash dan icon sungguhan, safe-area handling, error state offline yang nyata. Offline pass-and-play disebut di review notes sebagai pendukung, bukan sebagai argumen utama.

**3. Guideline 1.1.1 dan 1.1.2 — konten politik.**

- **1.1.1** verbatim: "*Defamatory, discriminatory, or mean-spirited content... Professional political satirists and humorists are generally exempt from this requirement.*" **Jangan bangun strategi di atas pengecualian ini.** Preseden Everyday Arcade / GOP Arcade: Apple bertanya dalam proses banding apakah salah satu developer memenuhi syarat sebagai satiris politik profesional, **satu orang memang memenuhi**, dan Apple tetap menolak — dengan alasan "the political cartoons exception does not apply to this political themed game". Mereka akhirnya rilis di web terbuka.
- **1.1.2** verbatim: "*'Enemies' within the context of a game cannot solely target a specific race, culture, real government, corporation, or any other real entity.*" ⚠️ Verifier mencatat peringkat riset awal (1.1.2 di atas 1.1.1) **arguable, bukan mapan** — klausul itu duduk di dalam paragraf soal kekerasan, dan semua contoh penegakan yang ditemukan adalah game perang. Game kartu non-kekerasan punya argumen nyata bahwa 1.1.2 tidak menempel sama sekali. **Tapi** verifier juga menemukan preseden yang riset awal lewatkan dan yang memperkeras poinnya: **Afghanistan '11 disetujui lalu DITARIK** dari App Store karena menggambarkan pemerintah nyata sebagai musuh. Jadi paparan 1.1.2 **tidak berakhir saat approval**.

Framing yang benar: pemain adalah dinasti fiktif yang bersaing melawan **dinasti fiktif lain** di dalam polity rekaan. Bukan melawan negara.

- **Preseden yang menyeimbangkan:** Bobble Rep (karikatur setiap anggota Kongres) ditolak karena "ridicules public figures", lalu **dibalik dan disetujui** setelah liputan pers. Pola di kedua kasus: reviewer first-pass default menolak konten politik; eskalasi, banding, dan visibilitas membaliknya. **Anggarkan satu siklus rejection-and-appeal.** Sekitar 40% submission pertama ditolak; review akun baru di kategori sensitif 2–5 hari, lebih lama saat puncak.

**4. Risiko trademark Hasbro — rendah, tapi ada satu blocker yang HARUS diperbaiki hari ini.** Lihat §5 Phase 0. Mekanik game tidak bisa di-copyright; yang dilindungi adalah nama, art, teks kartu verbatim, dan trade dress. Preseden hidup: **"Business Deal: Fun Card Game" (id1556196882)**, developer individu, rating 9+, v10.4, di-update minggu lalu — clone mekanik Monopoly Deal yang bertahan bertahun-tahun.

> **Koreksi verifier:** riset awal menempatkan risiko metadata di bawah Guideline 4.1(c). Salah. Teks 4.1(c) hanya menjangkau **icon dan nama aplikasi**, dan subjeknya "another **developer's**" brand — ditujukan ke copycat App Store, bukan ke pemegang IP board game. Trademark di metadata sebenarnya diatur **Guideline 5.2.1**, yang tidak pernah disebut riset awal. Bukti penentu: verifier mengecek listing Business Deal dan menemukan kata "Monopoly" **ada di SUBTITLE** ("Collect Monopoly Property Sets") — lebih prominan dari yang diduga — dan Apple tetap membiarkannya hidup. Toleransi Apple di kategori ini lebih lebar dari yang dikhawatirkan. Kita tetap tidak meniru taktik itu: jauhkan mark dari title, subtitle, keywords, screenshot, dan setiap deskripsi terlokalisasi.

**5. Guideline 1.2 — UGC.** Kalau online play punya **field teks bebas apa pun** (nickname, nama room, chat), kewajiban UGC menempel: content filter, mekanisme report, kemampuan blokir, contact info publik, EULA. Di game satir politik Indonesia, nickname teks bebas adalah vektor hampir pasti untuk konten yang menarik app. **Ship v1 dengan roster nama arketipe preset dan nol teks bebas.**

**6. Age rating.** Sistem baru sejak 24 Juli 2025: 4+, 9+, 13+, 16+, 18+ (12+ dan 17+ dihapus); kuesioner baru wajib sejak 31 Januari 2026. Kontra-intuitif tapi penting: **pilih 13+ atau 16+, jangan 9+**. Rating rendah mengundang scrutiny kids-privacy 5.1.4 atas model data Supabase **dan** membuat review konten 1.1.1 jauh lebih keras karena reviewer menilai konten yang ditujukan ke anak-anak. Jangan centang simulated gambling — tidak ada mekanik judi di sini.

### Web-wrapper vs rewrite — verdict jujur

| | **Capacitor + bundled static export** | **Rewrite React Native / Expo** |
|---|---|---|
| Effort | **4–7 hari** | **5–9 minggu** |
| Yang selamat gratis | 8 komponen (2.936 LOC), `globals.css` (189), `useCardDrag.ts` (220), `sound.ts` (256) — **~3.600 LOC kerja UI tersulit, tanpa mengetik apa pun** | Hanya `src/game/` (3.800 LOC, terverifikasi zero external import selain vitest), zod schema, ~90% zustand store |
| Yang harus dibangun ulang | — | Semua komponen, semua Tailwind class, drag system, dua @keyframes |
| Risiko rejection teknis | Rendah | Terendah |

**Ambil Capacitor.** Alasan terkuat: **risiko konten identik di semua opsi teknis**. Guideline 1.1.1/1.1.2 dan paparan pidana Indonesia tidak peduli framework apa yang kamu pakai. Menghabiskan 9 minggu untuk menurunkan risiko yang bukan risiko dominan adalah salah alokasi. Dan karena `src/game/` terbukti dependency-free, jalur Expo tetap tersedia kapan saja tanpa melitigasi ulang rules engine.

`useCardDrag.ts` adalah item risiko tertinggi kalau rewrite: ia hit-test lewat `document.elementFromPoint()` lalu berjalan ke luar melalui `.closest('[data-drop]')`. React Native tidak punya keduanya. Tiga detail interaksi yang komentarnya sendiri mencatat disetel dari kegagalan nyata di HP nyata — `touch-action: pan-x` arbitration, heuristik bias horizontal 1.6, rescue hold 240ms — harus diturunkan ulang dari nol.

**Yang JANGAN dilakukan: Capacitor dengan `server.url` menunjuk ke Vercel.** Tim Ionic sendiri menyatakan `server.url` dibuat untuk dev live-reload, bukan produksi, dan plugin Capacitor tidak berfungsi benar di remote-origin WebView.

### Biaya

| Item | Biaya |
|---|---|
| Apple Developer Program (individu) | **USD 99/tahun**. Butuh Apple Account + 2FA, usia dewasa, **nama hukum asli**. **Tidak butuh D-U-N-S** untuk individu. ⚠️ Alamat enrollment **tidak boleh P.O. box**. |
| NPWP, NIB Perorangan, TD-PSE, IGRS | Gratis atau nominal; biayanya waktu dan urutan, bukan uang |
| Pengacara pidana Indonesia (baca 106 kartu) | Asuransi termurah dalam proyek ini |
| Art 106 kartu | **Tidak termasuk** dalam estimasi 4–7 hari |
| Mac | Sudah punya (darwin) |

---

## 5. Implementation phases

### Klasifikasi file — baca ini sebelum menyentuh apa pun

**🟢 PURE CONTENT — ini tempat re-theme sebenarnya hidup:**
- `src/game/theme.ts` (159 LOC) — `GROUP_THEME`, sepuluh slot: label, hex, glyph, cards[]
- `src/game/cardText.ts` (39 LOC) — `ACTION_LABELS`, `ACTION_DETAIL`
- *baru:* `src/game/lore.ts` — semua string player-visible lain

**🟡 PRESENTATION — berubah, tapi bukan logika:**
- `src/components/CardFace.tsx` (560) — `ACTION_META`, `MONEY_TINT`, `cardLabel()`
- `src/components/HowToPlay.tsx` (248) — rewrite copy tunggal terbesar
- `src/components/ActionSheet.tsx` (380), `PendingPanel.tsx` (242), `CardDetail.tsx` (200), `GameTable.tsx` (956, hanya beberapa string)
- `src/app/globals.css` (189) — palet cloth/wood/boxred, blok `@theme` Tailwind v4
- `src/app/layout.tsx` (metadata, themeColor), `src/app/page.tsx` (copy lobby)

**🔴 ENGINE — JANGAN DISENTUH. Ini yang menjaga 198 test:**
`deck.ts` (212) · `types.ts` (251) · `state.ts` (143) · `moves.ts` (170) · `hints.ts` (175) · `rng.ts` (90) · `view.ts` (236) — plus ketujuh file test.

**🔴 UNTOUCHED sampai Phase 6:**
`src/server/*` · `src/store/*` · `src/lib/sound.ts` · `src/components/useCardDrag.ts`

**🟠 SATU PENGECUALIAN: `src/game/engine.ts` (863 LOC).** File ini menyimpan ~25 string log yang player-visible (baris 192, 211, 272, 290, 306, 336, 401, 437, 455, 473, 483, 492, 507, 542, 565, 589, 610, 639, 676, 695, 729, 762, 769, 777, 797, 806, 814). Kalau tidak diubah, log akan tetap berbahasa Inggris dan menyebut "Pass Go", "It's My Birthday", "$2M" di tengah tema Indonesia — dan itu juga meninggalkan trademark exposure. **Saya sudah verifikasi bahwa ini aman:**

```
✅ Tidak ada satu test pun yang assert teks log. (grep 'log' src/game/*.test.ts → hanya view.test.ts:42-43, mengecek nama key redaksi)
❌ TAPI engine.test.ts MEMANG assert error.message — baris 191, 240, 242, 253, 291, 345, 354, 463, 485
   → /completed set/, /house first/, /pay in full/, dst.
   → Jangan pernah me-re-theme string ERROR. Hanya string LOG.
```

Perubahannya: pindahkan teks log ke `src/game/lore.ts`, `engine.ts` hanya menukar literal jadi pemanggilan fungsi. Nol perubahan logika, nol perubahan test.

**🐛 Bug yang ditemukan sambil jalan:** `src/game/engine.ts:473` menulis `` `${player.name} built a ${c.action} on ...` `` — menginterpolasi `ActionKey` mentah, jadi mencetak "built a house", bukan label kartunya. Harus membaca dari `ACTION_LABELS` seperti semua site lain.

### Invariant yang harus dipatuhi re-theme (diverifikasi langsung dari test)

1. **JANGAN rename anggota union `GroupKey` / `ActionKey` di `src/game/types.ts`.** Card id dibangun dari key itu (`prop-brown-0`, `act-house-0`, `wild-any-0`, `rent-lightBlue+brown-0`), di-hardcode di `engine.test.ts`, dan dipersistensi sebagai Supabase jsonb lewat `src/server/store-supabase.ts`. Rename = setiap room tersimpan invalid + ripple ke `engine.ts`, `view.ts`, `hints.ts`, `moves.ts`, `src/server/schema.ts`. **String saja.**

2. **Ukuran sepuluh slot terkunci** (`src/game/deck.ts:41-50`) — bukan "dua yang 2, lima yang 3":
   `brown 2 · lightBlue 3 · pink 3 · orange 3 · red 3 · yellow 3 · green 3 · darkBlue 2 · rail 4 (non-buildable) · utility 2 (non-buildable)`
   Tangga rent: `[1,2]` → `[1,2,3]` → `[1,2,4]` → `[1,3,5]` → `[2,3,6]` → `[2,4,6]` → `[2,4,7]` → **`[3,8]`**. Slot 1 harus terbaca kecil, slot 8 harus terbaca raksasa, atau angkanya berhenti mengajari pemain.

3. **`theme.test.ts` mengunci dua warna:** slot ber-key `yellow` harus tetap terang-hangat (`readableOn` → `INK`, dan kontras terhadap putih **< 2** — baris 26, 84); slot ber-key `rail` harus tetap nyaris hitam (`readableOn` → `PAPER`, dan `inkFor(rail) === rail` tak berubah — baris 28, 80). Nama boleh apa saja; warnanya tidak.

4. **`deck.test.ts:84-91`:** `cards.length` harus **persis** `setSize`, setiap nama non-kosong, kesepuluh hex **berbeda**, kesepuluh glyph **berbeda**.

---

### Phase 0 — Hapus paparan trademark ⛔ RELEASE BLOCKER

**Saya verifikasi hari ini:** `src/game/cardText.ts` `ACTION_LABELS` mereproduksi nama kartu Hasbro **verbatim** — `'Pass Go'`, `'Sly Deal'`, `'Forced Deal'`, `'Deal Breaker'`, `'Debt Collector'`, `"It's My Birthday"`, `'Just Say No!'`, `'Double The Rent'`, `'House'`, `'Hotel'`. `ACTION_DETAIL` juga menyebut "Pass Go". Header `theme.ts` mengklaim "Everything player-visible is original" — **klaim itu saat ini tidak benar.** `src/components/CardFace.tsx` `ACTION_META` mengulanginya. Nama repo `deal-cards` memperparah.

- **Berubah:** `src/game/cardText.ts`, `src/components/CardFace.tsx` (`ACTION_META`)
- **Ukuran:** ~20 string, < 1 jam
- **Bukti:** `grep -riE "pass go|sly deal|forced deal|deal breaker|just say no|my birthday|monopoly" src/ public/ README.md` → **nol hasil**

### Phase 1 — Content re-theme (inti)

- **Berubah:** `src/game/theme.ts` (sepuluh `GROUP_THEME`), `src/game/cardText.ts` (label + detail final), **baru** `src/game/lore.ts`
- **Ukuran:** ~200 LOC, ~1 hari
- **Split struktural:** `theme.ts` menyisakan hanya matematika warna (`relativeLuminance`, `contrastRatio`, `readableOn`, `inkFor` — ini benar-benar dites, jangan dipindah); semua string player-visible pindah ke `lore.ts`. Ini membuka `lore.id.ts` / `lore.en.ts` untuk bilingual nanti — game ini belum punya i18n sama sekali.
- **Bukti:** `npx vitest run` → **tetap 198 passed**. `theme.test.ts` dan `deck.test.ts` otomatis memberi tahu warna baru mana yang tidak terbaca, glyph mana yang duplikat, set mana yang salah jumlah. **Ini safety net yang jarang dipunyai re-theme.**

### Phase 2 — Presentation + mata uang

- **Berubah:** `src/components/CardFace.tsx` (`MONEY_TINT`, `cardLabel()`), `src/app/globals.css` (palet), `src/app/layout.tsx` (metadata/themeColor), `src/game/engine.ts` (string log saja, pengecualian di atas + fix bug baris 473)
- **Mata uang:** tambahkan satu helper `formatMoney(v)` dan ganti ~10 site `` `$${x}M` `` yang tersebar di `engine.ts`, `cardText.ts`, `CardFace.tsx`, `ActionSheet.tsx`, `HowToPlay.tsx`. `$` → `Rp`. **"M" sudah berarti miliar dalam Bahasa Indonesia**, jadi tabel rent, test, dan setiap baris log tetap terbaca benar dengan edit dua karakter.
- **Ukuran:** ~150 LOC diff, ~1 hari
- **Bukti:** 198 test tetap hijau; screenshot manual semua 10 grup + 6 denominasi; tidak ada `$` tersisa di UI

### Phase 3 — Rewrite copy + disclaimer

- **Berubah:** `src/components/HowToPlay.tsx` (248 baris, terbesar), `ActionSheet.tsx` (baris 91, 134, 138, 221, 322, 363, 379), `PendingPanel.tsx` (94, 136-138), `GameTable.tsx` (376-377), `CardDetail.tsx`, `src/app/page.tsx`
- **Tambah:** splash disclaimer dwibahasa — republik fiktif, arketipe fiktif, satir mekanisme
- **Ukuran:** ~400 LOC, 1–2 hari
- **Bukti:** `grep -rn '\$' src/components/ src/app/` bersih; baca seluruh HowToPlay dari awal seolah pemain baru

### Phase 4 — Ship ke web + playtest ⛔ GATE

Deploy ke Vercel. **20–30 playtester Indonesia.** Konfirmasi leluconnya nyampe dan glossary untuk non-Indonesia terbaca. **Bekukan string set.**

- **Bukti:** semua 10 grup bisa disebut ulang oleh playtester tanpa membaca kartu; tidak ada kartu yang membuat siapa pun menyebut satu nama tokoh nyata (**ini tes hukumnya**)
- **Jangan gabungkan re-theme dan native wrap dalam satu perubahan.** Kalau review memantul, kamu tidak akan tahu separuh mana penyebabnya.

### Phase 5 — Rantai kepatuhan (PARALEL, lead time terpanjang — mulai bersamaan Phase 1)

`NPWP` → `NIB Perorangan` (oss.go.id) → `TD-PSE Lingkup Privat` (Komdigi) → akun IGRS → self-classification → verifikasi → sertifikat. Paralel: **pengacara pidana Indonesia membaca daftar 106 kartu beku dari Phase 4**; tulis privacy policy (repo belum punya); jawab App Privacy; siapkan icon 1024px dan screenshot (`public/` masih berisi placeholder create-next-app: `file.svg`, `globe.svg`, `next.svg`, `vercel.svg`, `window.svg`; `README.md` masih boilerplate).

- **Bukti:** sertifikat IGRS di tangan; sign-off tertulis pengacara

### Phase 6 — Decouple client/server (di WEB, sebelum tooling native ada)

**Blocker yang ditemukan riset dan saya konfirmasi di `src/server/identity.ts`:** `identityCookieOptions` = `{ httpOnly: true, sameSite: 'lax', secure, path: '/' }`, nilainya playerId ber-HMAC yang diverifikasi `timingSafeEqual`. Desain first-party yang benar — tapi app Capacitor yang di-bundle berjalan di origin `capacitor://localhost`, jadi setiap panggilan ke Vercel jadi cross-site: `SameSite=lax` **tidak akan melampirkan cookie**, dan ITP WKWebView memperlakukan domain Vercel sebagai third-party. **Setiap pemain jadi anonim di setiap request, dan ini gagal saat runtime, bukan saat build** — tidak akan muncul di CI.

- **Perbaikan:** pindahkan identitas ke header `Authorization: Bearer <signed-token>`, simpan di `@capacitor/preferences`, baca di `identity.ts` **berdampingan dengan** cookie (bukan menggantikan) supaya deployment web tetap jalan. Tambah absolute API base di satu konstanta config. Tambah CORS.
- **Menyentuh:** `src/server/identity.ts`, 5 route di `src/app/api/rooms/`, 6 fetch site di `src/store/online.ts`
- **Ukuran:** ~1 hari · **Bukti:** jalan di browser dengan cookie dimatikan

### Phase 7 — Siapkan static export

**Blocker kedua:** `src/app/r/[code]/page.tsx` adalah dynamic segment; `output: 'export'` butuh `generateStaticParams()` yang mengenumerasi semua path saat build. Room code dibuat saat runtime → build gagal.

- **Perbaikan murah:** halaman itu **sudah** `'use client'` dan mengambil code lewat `useParams` — ganti ke `useSearchParams`, ~10 baris. **Kabar baik yang saya konfirmasi:** tidak ada `cookies()` call dan tidak ada server component di `src/app/` sama sekali; kedua page `'use client'`. Itu pembunuh static-export yang biasa, dan app ini tidak punya.
- **Juga:** `next.config.ts` → `output: 'export'`, `images.unoptimized`; **hapus dependency `motion` ^13.2.0** (ada di `package.json` tapi tidak di-import di mana pun di `src/` — dead dep)
- **Ukuran:** ~½ hari · **Bukti:** `npm run build` menghasilkan `out/` dan `out/index.html` jalan dari `file://`

### Phase 8 — Capacitor shell + kemampuan native

Bundle `out/` ke dalam binary. **Jangan** `server.url`. Tambah, sebagai fitur inti bukan bonus: APNs push untuk "giliranmu" (**ini juga menggantikan polling** — `src/store/online.ts` melakukan `setInterval` 1.5 detik ke `/version`; iOS menangguhkan timer di background, jadi notifikasi giliran **tidak akan pernah sampai** dan game akan terasa mati), `@capacitor/haptics` saat kartu dijatuhkan, native share sheet untuk room code, splash + icon, safe-area di sekitar meja dan hand rail, error state offline yang nyata.

**Gotcha khusus WKWebView:** set `AVAudioSession` category, atau `src/lib/sound.ts` akan dibungkam hardware mute switch dan terlihat seperti "suaranya rusak".

- **Ukuran:** 3–5 hari · **Bukti:** jalan di iPhone fisik dengan Airplane Mode (pass-and-play), lalu online dengan dua device

### Phase 9 — TestFlight + submit

Review notes yang menyatakan eksplisit: republik fiktif, arketipe fiktif, satir mekanisme dengan garis keturunan anti-corruption education (sebut preseden domestik: Politrik/Kummara didukung KPK, Terajana). Beri reviewer room code demo yang hidup + instruksi pass-and-play. Rating **13+/16+**. Deklarasikan DSA trader status (wajib meski tidak distribusi EU). **Anggarkan 2–3 siklus review, bukan satu.**

---

## 6. What I would do first

**Satu commit, satu file, 30–60 menit: ganti `GROUP_THEME` di `/Users/bimamaulana/projects/deal-cards/src/game/theme.ts`.**

Sepuluh slot, label + hex + glyph + nama kartu. Tidak ada yang lain. Lalu:

```bash
npx vitest run src/game/theme.test.ts src/game/deck.test.ts
```

Kenapa ini yang pertama:

- **Ini membuat tema jadi nyata.** Begitu grup bernama Kampung Mufakat sampai Ring Satu, seluruh game langsung membaca sebagai game yang berbeda — tabel, hand, log, semuanya, tanpa menyentuh satu komponen pun.
- **Ini satu-satunya perubahan yang memberi nilai balik otomatis.** `theme.test.ts` memberi tahu palet baru mana yang gagal WCAG AA, `inkFor()` mana yang tidak bisa dibuat terbaca, dan apakah kamu tak sengaja melanggar kunci `yellow`/`rail`. `deck.test.ts` memberi tahu set mana yang salah jumlah kartu dan hex/glyph mana yang bentrok. Kamu mendapat nilai untuk pekerjaan desainmu dalam hitungan detik.
- **Nol risiko.** Kalau 198 test tetap hijau, kamu tahu secara mekanis engine tidak tersentuh.

Langsung setelahnya, di commit yang sama atau berikutnya: `src/game/cardText.ts` — karena itu Phase 0, dan itu menghapus paparan trademark Hasbro sekaligus.

---

## 7. Risks and open questions

### Yang riset tidak bisa selesaikan

1. **⚠️ TERBESAR: tidak ada bukti ke arah mana pun apakah app satir politik Indonesia pernah ditolak atau ditarik dari App Store.** Riset mencari khusus dan menemukan nol. Ini **data point paling menentukan untuk seluruh rencana publikasi** dan ia masih kosong. Preseden yang kita punya (GOP Arcade, Bobble Rep, Afghanistan '11) semuanya Amerika.
2. **Apakah IGRS memberi RC pada satir politik benar-benar belum teruji.** Penegakan Komdigi 2025–2026 yang ditemukan menyasar game earn-money palsu, gacha, dan age-gating — bukan konten politik. Tapi RC didefinisikan sebagai konten yang "melanggar hukum dan peraturan", dan IGRS dilaporkan memakai kriteria lebih ketat soal norma sosial.
3. **Apakah polisi menghormati gerbang Pasal 220 di loket.** Basis buktinya satu insiden, dan verifier menunjukkan insiden itu **mendukung kesimpulan sebaliknya**. Praktik kepolisian sering tertinggal dari putusan MK berbulan-bulan.
4. **ITE Pasal 28(2) vs KUHP Pasal 242 — instrumen mana yang berlaku.** KUHP Pasal 622(1) huruf r mencabut ITE 28(2)/45A(2) sejak 2 Januari 2026 (KUHP punya penggantinya sendiri di Pasal 242, 3 tahun), tapi UU 1/2024 memberlakukan ulang nomor pasal ITE. Selisih 6 tahun vs 3 tahun, belum terselesaikan.
5. **KUHP Pasal 219 tidak memuat pengecualian kepentingan umum sendiri.** Pasal 219 adalah pasal yang **benar-benar cocok untuk app yang dipublikasikan** (penyebaran lewat teknologi informasi), dan ia tidak mengulang pengecualian Pasal 218(2). Bacaan yang lebih baik: 219 mengimpor definisi unsur dari 218. Belum ada pengadilan yang memutuskan. **Angkat ini eksplisit ke pengacara.**
6. **Kedua putusan MK yang menopang seluruh posisi hukum berumur beberapa minggu dan sama sekali belum teruji.** Riset tidak bisa mengakses mkri.id (HTTP 403 setiap kali); pengacara harus menarik PDF putusan primernya.

### Risiko yang bisa dimitigasi tapi harus diputuskan

7. **"Trah" ada di daftar istilah yang belum diverifikasi** — dan itu kandidat nama aplikasi. Sama untuk *katebelece, upeti, proyek mercusuar, tukar guling, ijon, sowan, restu, tikus berdasi*. Verifikasi sebelum menyentuh muka kartu.
8. **Toponimi rekaan harus dicek terhadap nama administratif Indonesia yang nyata** — Adiwangsa, Sumbergede, Mandala Jaya, Nusa Dwipa, Tirtamaya belum dicek terhadap registri mana pun.
9. **`theme.test.ts` menghardcode salinan sendiri dari nilai `globals.css`:** `CLOTH = '#b9ccd8'`, `SEAT = '#fdfaf3'` (baris 49-50). Saat kamu me-re-theme meja, `globals.css` berubah sementara test tetap meng-assert warna lama — **ia akan lulus sambil tidak memberitahumu apa-apa.** Perbaiki dengan import, atau nyatakan ulang keduanya.
10. **Statistik dari media Indonesia (hitungan komisaris BUMN, angka KASN 90%) dikutip as-reported.** Kalau muncul di materi publik, sumberkan ulang ke institusi primernya.
11. **PSE registration memotong dua arah:** wajib secara hukum, tapi ia mengidentifikasi developer ke Komdigi secara formal dan menciptakan kanal takedown administratif langsung. Tidak mendaftar juga berisiko diblokir. **Tidak ada opsi bersih di sini** — ini percakapan tersendiri dengan pengacara.
12. **Estimasi effort tidak termasuk art 106 kartu, store copy, screenshot, dan latensi App Review.** 4–7 hari itu engineering saja.
13. **Kamu harus menjaga Vercel dan Supabase hidup selama umur listing.** Apple menghapus app yang backend-nya mati.
14. **Kondisi politik memburuk terlepas dari buku undang-undang.** SAFEnet menyebut "mutasi otoritarianisme digital"; Q2 2026 naik >⅓ YoY. **Launch dekat demonstrasi, pemilu, atau titik panas politik membawa risiko jauh lebih besar dibanding launch yang sama di periode tenang.** Ini variabel yang kamu kendalikan gratis — pakai.