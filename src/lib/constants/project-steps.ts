export interface ProjectStep {
  step: number;
  name: string;
  description: string;
  phase: 'phase1' | 'phase2';
}

export const PROJECT_STEPS: ProjectStep[] = [
  // Fase 1 (6 evaluators + Ketua Tim)
  { step: 1, name: 'Inisiasi', description: 'Pembentukan tim dan penetapan ruang lingkup proyek', phase: 'phase1' },
  { step: 2, name: 'Pendaftaran Mitra', description: 'Pembukaan pendaftaran Fase 1', phase: 'phase1' },
  { step: 3, name: 'Penutupan Pendaftaran', description: 'Penutupan periode pendaftaran Fase 1', phase: 'phase1' },
  { step: 4, name: 'Evaluasi Tahap 1', description: 'Evaluasi 6 aspek terhadap dokumen dan data mitra', phase: 'phase1' },
  { step: 5, name: 'Persetujuan Ketua Tim', description: 'Persetujuan shortlist oleh Ketua Tim', phase: 'phase1' },
  { step: 6, name: 'Pengumuman Shortlist', description: 'Pengumuman mitra yang lolos ke Fase 2', phase: 'phase1' },
  // Fase 2 (EBD menetapkan pemenang langsung)
  { step: 7, name: 'Pendaftaran Fase 2', description: 'Registrasi dan upload dokumen Fase 2', phase: 'phase2' },
  { step: 8, name: 'Penutupan Fase 2', description: 'Penutupan periode upload dokumen Fase 2', phase: 'phase2' },
  { step: 9, name: 'Penetapan Pemenang', description: 'EBD memilih mitra pemenang dan melampirkan dokumen pendukung', phase: 'phase2' },
  { step: 10, name: 'Pengumuman Pemenang', description: 'Pemenang diumumkan dan seluruh mitra menerima hasil seleksi', phase: 'phase2' },
];

export const PHASE1_STEPS = PROJECT_STEPS.filter((s) => s.phase === 'phase1');
export const PHASE2_STEPS = PROJECT_STEPS.filter((s) => s.phase === 'phase2');
export const PHASE3_STEPS: ProjectStep[] = []; // Removed — 2-phase system
