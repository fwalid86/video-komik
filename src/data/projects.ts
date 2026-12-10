import type { ComicProject } from '../types/dialogue';
import { COMEDY_SCRIPT } from './comedyScript';
import { SUAMI_SELALU_SALAH_SCRIPT } from './suamiIstriScript';
import { SUAMI_PALING_JUJUR_SCRIPT } from './suamiJujurScript';

export const BUILTIN_PROJECTS: ComicProject[] = [
  {
    id: 'raka-nadia',
    projectNumber: 1,
    title: 'Raka & Nadia: Panggung Komedi Kampus',
    subtitle: 'Komedi dua babak antara mahasiswa panik dan mahasiswi deadpan di kampus & perpustakaan.',
    genre: 'Komedi Kampus',
    durationLabel: '±65 detik',
    defaultAspectRatio: '16:9',
    castMode: 'campus',
    leftCharacter: {
      id: 'raka',
      name: 'Raka',
      tagline: 'Mahasiswa panik, dramatis, dan suka salah tingkah',
      defaultGeminiVoice: 'Puck',
      accentColor: '#D9482B',
    },
    rightCharacter: {
      id: 'nadia',
      name: 'Nadia',
      tagline: 'Mahasiswi datar, cerdas, dan jago melontar sindiran',
      defaultGeminiVoice: 'Kore',
      accentColor: '#2D6A4F',
    },
    scenes: [
      {
        id: 'courtyard',
        label: 'Babak 1 · Halaman Kampus',
        shortLabel: 'Kampus',
        src: '/src/assets/images/campus_courtyard_bg_1796935189033.jpg',
        alt: 'Latar halaman kampus universitas bergaya komik cerah dengan pepohonan dan bangunan akademik',
      },
      {
        id: 'library',
        label: 'Babak 2 · Perpustakaan Kampus',
        shortLabel: 'Perpustakaan',
        src: '/src/assets/images/campus_library_bg_1796935190357.jpg',
        alt: 'Latar interior perpustakaan kampus bergaya komik dengan rak buku kayu dan jendela besar',
      },
    ],
    lines: COMEDY_SCRIPT,
  },
  {
    id: 'suami-selalu-salah',
    projectNumber: 2,
    title: 'Suami Selalu Salah!',
    subtitle: 'Komedi rumah tangga ±60 detik dengan dialog natural, celetukan spontan, dan punchline khas pasutri.',
    genre: 'Komedi Rumah Tangga',
    durationLabel: '60 detik',
    defaultAspectRatio: '9:16',
    castMode: 'pasutri',
    leftCharacter: {
      id: 'suami',
      name: 'Suami',
      tagline: 'Santai, sok pintar, suka mencari pembelaan',
      defaultGeminiVoice: 'Puck',
      accentColor: '#2563EB',
    },
    rightCharacter: {
      id: 'istri',
      name: 'Istri',
      tagline: 'Cerewet, cerdas, ceplas-ceplos, selalu punya jawaban',
      defaultGeminiVoice: 'Aoede',
      accentColor: '#D9482B',
    },
    scenes: [
      {
        id: 'living-room',
        label: 'Ruang Tamu · Rumah Pasutri',
        shortLabel: 'Ruang Tamu',
        src: '/src/assets/images/suami_istri_living_room_bg_1796941829602.jpg',
        alt: 'Latar ruang tamu rumah modern Indonesia bergaya komik 2D semi-realistis dengan sofa dan TV',
      },
      {
        id: 'dining',
        label: 'Meja Makan · Makan Malam',
        shortLabel: 'Meja Makan',
        src: '/src/assets/images/suami_istri_dining_bg_1796941829754.jpg',
        alt: 'Latar ruang makan dan dapur rumah Indonesia bergaya komik 2D semi-realistis yang hangat',
      },
    ],
    lines: SUAMI_SELALU_SALAH_SCRIPT,
    socialCaption:
      'Katanya menikah itu menyatukan dua hati. Tapi kok setiap hari malah menyatukan dua pendapat yang nggak pernah sama? 🤣🤣\n\nTag pasanganmu! Jangan sampai remote TV jadi awal perang dunia ketiga! 😂',
    directionNotes: [
      'Animasi 2D komik semi-realistis dengan ekspresi wajah berlebihan (melotot, panik peluk bantal, senyum sok santai).',
      'Pergantian adegan cepat sekitar 2–4 detik per dialog agar ritme komedi pasutri tetap padat.',
      'Efek suara komedi khusus saat istri melotot + zoom-in dinamis pada setiap punchline.',
      'Musik latar komedi rumah tangga ringan dengan ducking otomatis saat karakter berdialog.',
    ],
  },
  {
    id: 'suami-paling-jujur',
    projectNumber: 3,
    title: 'Suami Paling Jujur Sedunia',
    subtitle: 'Plot twist berlapis ±60 detik — dari percakapan ringan hingga jawaban jujur yang membalikkan semua logika.',
    genre: 'Komedi Rumah Tangga · Plot Twist',
    durationLabel: '±60 detik',
    defaultAspectRatio: '9:16',
    castMode: 'pasutri',
    leftCharacter: {
      id: 'suami',
      name: 'Suami',
      tagline: 'Terlalu jujur, santai di awal, panik saat menghadap kamera',
      defaultGeminiVoice: 'Puck',
      accentColor: '#2563EB',
    },
    rightCharacter: {
      id: 'istri',
      name: 'Istri',
      tagline: 'Sensitif saat bercermin, tajam menginterogasi, siap lempar bantal',
      defaultGeminiVoice: 'Aoede',
      accentColor: '#D9482B',
    },
    scenes: [
      {
        id: 'family-room',
        label: 'Scene 1 · Pertanyaan Berbahaya',
        shortLabel: 'Scene 1 · Cermin',
        src: '/src/assets/images/ruang_keluarga_cermin_bg_1796943473176.jpg',
        alt: 'Latar ruang keluarga Indonesia dengan sofa nyaman dan cermin berdiri bergaya komik 2D',
      },
      {
        id: 'living-room',
        label: 'Scene 2 · Plot Twist',
        shortLabel: 'Scene 2 · Plot Twist',
        src: '/src/assets/images/suami_istri_living_room_bg_1796941829602.jpg',
        alt: 'Latar ruang keluarga sudut sofa saat istri mengambil HP suami dan suami menghadap kamera',
      },
    ],
    lines: SUAMI_PALING_JUJUR_SCRIPT,
    socialCaption:
      'Katanya jangan pernah bohong sama istri. Pas jujur beneran, malah disuruh tidur di luar! 😂🤣\n\nMENIKAH: TEMPAT DI MANA KEJUJURAN PUNYA KONSEKUENSI! Tag pasanganmu yang paling "jujur"! 🛋️💨',
    directionNotes: [
      'Kunci komedi: Jangan terlalu cepat membawakan dialog. Berikan jeda 1–2 detik sebelum punchline, terutama saat suami menjawab pertanyaan istri.',
      'Ekspresi wajah harus ikut bercerita: istri bercermin lalu melotot tajam, suami meletakkan HP lalu panik menghadap kamera.',
      'Scene 2 membalikkan seluruh logika Scene 1 dengan plot twist berlapis dan jeda dramatis sebelum punchline akhir.',
      'Ending ditutup lemparan bantal, suami kabur, dan kartu teks: "MENIKAH: TEMPAT DI MANA KEJUJURAN PUNYA KONSEKUENSI! 🤣"',
    ],
  },
];
