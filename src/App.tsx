import { useState, useEffect, useCallback } from 'react';
import type { Exam, Clinic, Report, UserProfile } from './types';
import { INITIAL_CLINICS, INITIAL_EXAMS } from './data/mockData';
import { DEMO_USERS } from './data/mockUsers';
import { AuthProvider, useAuth } from './context/AuthContext';
import { LoginPage } from './components/Auth/LoginPage';
import { Header } from './components/Header';
import { DemandQueue } from './components/LaudistaPortal/DemandQueue';
import { ClinicDashboard } from './components/ClinicPortal/ClinicDashboard';
import { AdminDashboard } from './components/AdminPortal/AdminDashboard';
import { ReportEditor } from './components/Editor/ReportEditor';
import { ExamUploadModal } from './components/ClinicPortal/ExamUploadModal';
import { ReportViewModal } from './components/ReportViewModal';
import { formatDoctorDisplayName } from './utils/cryptoSim';
import { supabase, isSupabaseConfigured } from './services/supabase';
import { fetchExamsFromSupabase, saveExamToSupabase, saveReportToSupabase, deleteExamFromSupabase } from './services/examService';
import './App.css';

function MainAppContent() {
  const { isAuthenticated, currentUser, role } = useAuth();

  // Limpar dados de teste antigos do storage ao inicializar
  useEffect(() => {
    localStorage.removeItem('am_laudos_clinics_v1');
    localStorage.removeItem('am_laudos_doctors_v1');
    localStorage.removeItem('am_laudos_exams_v1');
    if (localStorage.getItem('am_laudos_exams_v2')) {
      localStorage.removeItem('am_laudos_exams_v2');
      try {
        indexedDB.deleteDatabase('am_laudos_files_db');
      } catch (e) {
        console.warn(e);
      }
    }
  }, []);

  const [clinics, setClinics] = useState<Clinic[]>(() => {
    const saved = localStorage.getItem('am_laudos_clinics_v2');
    if (saved) {
      try {
        return JSON.parse(saved);
      } catch (e) {
        console.error('Falha ao restaurar clínicas locais:', e);
      }
    }
    return INITIAL_CLINICS;
  });

  const [doctors, setDoctors] = useState<UserProfile[]>(() => {
    const saved = localStorage.getItem('am_laudos_doctors_v2');
    if (saved) {
      try {
        return JSON.parse(saved);
      } catch (e) {
        console.error('Falha ao restaurar médicos locais:', e);
      }
    }
    return DEMO_USERS.filter(u => u.role === 'MEDICO_LAUDISTA');
  });

  const [exams, setExams] = useState<Exam[]>(() => {
    // Purga única de dados de teste de versões legadas sem destruir o cache IndexedDB em uso
    const hasLegacyExams = Boolean(
      localStorage.getItem('am_laudos_exams_v1') ||
      localStorage.getItem('am_laudos_exams_v2') ||
      localStorage.getItem('am_laudos_exams_v3')
    );
    if (hasLegacyExams) {
      localStorage.removeItem('am_laudos_exams_v1');
      localStorage.removeItem('am_laudos_exams_v2');
      localStorage.removeItem('am_laudos_exams_v3');
      try {
        indexedDB.deleteDatabase('am_laudos_files_db');
      } catch (e) {
        console.warn(e);
      }
    }
    const saved = localStorage.getItem('am_laudos_exams_v4');
    if (saved) {
      try {
        return JSON.parse(saved);
      } catch (e) {
        console.error('Falha ao restaurar exames locais:', e);
      }
    }
    return INITIAL_EXAMS;
  });

  // Modo de visualização do Administrador (permite ao Admin alternar entre telas)
  const [adminView, setAdminView] = useState<'admin' | 'laudista' | 'clinica'>('admin');

  // Visão estrita e inegociável por perfil:
  // - MEDICO_LAUDISTA: visualiza ESTRITAMENTE a Central de Laudos ('laudista')
  // - TECNICO_CLINICA: visualiza ESTRITAMENTE o Portal das Clínicas ('clinica')
  // - ADMIN: pode alternar conforme adminView
  const currentView: 'laudista' | 'clinica' | 'admin' = (() => {
    if (role === 'MEDICO_LAUDISTA') return 'laudista';
    if (role === 'TECNICO_CLINICA') return 'clinica';
    if (role === 'ADMIN') return adminView;
    return 'laudista';
  })();

  const [selectedExamToReport, setSelectedExamToReport] = useState<Exam | null>(null);
  const [viewingReportExam, setViewingReportExam] = useState<Exam | null>(null);
  const [isUploadModalOpen, setIsUploadModalOpen] = useState(false);
  const [initialUploadFiles, setInitialUploadFiles] = useState<File[]>([]);

  // Sincronizar metadados leves de exames no localStorage (nunca grava PDF/Base64 para não estourar cota de 5MB)
  useEffect(() => {
    try {
      const sanitizedExams = exams.map(({ fileDataUrl: _ignoredDataUrl, fileUrl, ...rest }) => ({
        ...rest,
        fileUrl: fileUrl && !fileUrl.startsWith('data:') ? fileUrl : undefined
      }));
      localStorage.setItem('am_laudos_exams_v4', JSON.stringify(sanitizedExams));
    } catch (e) {
      console.warn('Aviso ao sincronizar exames no localStorage:', e);
    }
  }, [exams]);

  // Sincronizar clínicas no localStorage
  useEffect(() => {
    localStorage.setItem('am_laudos_clinics_v2', JSON.stringify(clinics));
  }, [clinics]);

  // Sincronizar médicos no localStorage
  useEffect(() => {
    localStorage.setItem('am_laudos_doctors_v2', JSON.stringify(doctors));
  }, [doctors]);

  // Carregar dados reais do Supabase apenas após autenticação (economiza requisições no plano Free)
  useEffect(() => {
    if (!isAuthenticated || !isSupabaseConfigured || !supabase) return;

    // Carregar clínicas do banco (apenas colunas necessárias para economizar banda do Supabase)
    supabase
      .from('clinicas')
      .select('id, nome, cnes, cidade, estado, telefone, email, ativo')
      .order('nome', { ascending: true })
      .then(({ data, error }) => {
        if (!error && data && data.length > 0) {
          const remoteClinics: Clinic[] = data.map((c: any) => ({
            id: c.id,
            name: c.nome,
            cnes: c.cnes,
            city: c.cidade,
            state: c.estado,
            phone: c.telefone || '(11) 3000-0000',
            email: c.email,
            active: c.ativo !== false
          }));
          setClinics(remoteClinics);
        }
      });

    // Carregar médicos cadastrados do banco (apenas colunas necessárias para minimizar tráfego)
    supabase
      .from('perfis')
      .select('id, nome_completo, tipo, crm, uf_crm, especialidade, telefone, ativo')
      .order('nome_completo', { ascending: true })
      .then(({ data, error }) => {
        if (!error && data && data.length > 0) {
          const doctorRows = data.filter((p: any) => p.tipo === 'MEDICO_LAUDISTA' || (Boolean(p.crm) && p.tipo !== 'ADMIN' && p.tipo !== 'TECNICO_CLINICA'));

          const savedDocs: UserProfile[] = (() => {
            try {
              return JSON.parse(localStorage.getItem('am_laudos_doctors_v2') || '[]');
            } catch {
              return [];
            }
          })();

          const remoteDocs: UserProfile[] = doctorRows.map((p: any) => {
            const matchedSaved = savedDocs.find(s => s.id === p.id || (s.crm && s.crm === p.crm));
            return {
              id: p.id,
              name: formatDoctorDisplayName(p.nome_completo),
              email: matchedSaved?.email || p.email || 'medico@amlaudos.com.br',
              role: 'MEDICO_LAUDISTA' as const,
              crm: p.crm || '',
              uf: p.uf_crm || 'SP',
              specialty: p.especialidade || 'Cardiologia Clínica e Eletrofisiologia',
              phone: p.telefone || matchedSaved?.phone
            };
          });

          // Mesclar com médicos do localStorage para garantir que nenhum profissional cadastrado se perca
          const merged = [...remoteDocs];
          savedDocs.forEach(s => {
            if (!merged.some(m => m.id === s.id || (m.crm && m.crm === s.crm) || (m.email && m.email.toLowerCase() === s.email?.toLowerCase()))) {
              merged.push(s);
            }
          });

          if (merged.length > 0) {
            setDoctors(merged);
            try {
              localStorage.setItem('am_laudos_doctors_v2', JSON.stringify(merged));
            } catch (e) {
              console.warn('Erro ao sincronizar médicos no localStorage:', e);
            }
          }
        }
      });
  }, [isAuthenticated]);

  // Carregar e sincronizar metadados de exames do Supabase (otimizado para plano Free)
  const loadExams = useCallback(async () => {
    if (!isSupabaseConfigured || !supabase) return;
    try {
      const clinicFilter = role === 'TECNICO_CLINICA' ? currentUser?.clinicId : undefined;
      const remoteExams = await fetchExamsFromSupabase(clinicFilter);
      if (remoteExams !== null) {
        setExams(remoteExams);
      }
    } catch (err) {
      console.warn('Aviso ao sincronizar exames remotos:', err);
    }
  }, [role, currentUser?.clinicId]);

  // Sincronização em tempo real (WebSocket Realtime com debounce + polling leve de 45s pausado em segundo plano)
  useEffect(() => {
    if (!isAuthenticated) return;

    loadExams();

    let debounceTimer: ReturnType<typeof setTimeout> | null = null;
    const scheduleReload = () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        loadExams();
      }, 1500);
    };

    // Polling de segurança apenas quando a aba está visível (economiza >80% de requisições no Supabase Free)
    const interval = setInterval(() => {
      if (typeof document === 'undefined' || !document.hidden) {
        loadExams();
      }
    }, 45000);

    // Atualiza imediatamente ao retornar para a aba
    const handleVisibilityChange = () => {
      if (!document.hidden) {
        loadExams();
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    // Canal Realtime do Supabase para atualização instantânea sem polling agressivo
    let channel: any = null;
    if (isSupabaseConfigured && supabase) {
      try {
        channel = supabase
          .channel('exames-realtime-channel')
          .on('postgres_changes', { event: '*', schema: 'public', table: 'exames' }, scheduleReload)
          .on('postgres_changes', { event: '*', schema: 'public', table: 'laudos' }, scheduleReload)
          .subscribe();
      } catch {
        console.warn('Realtime fallback ativo');
      }
    }

    return () => {
      clearInterval(interval);
      if (debounceTimer) clearTimeout(debounceTimer);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      if (channel && supabase) {
        supabase.removeChannel(channel);
      }
    };
  }, [isAuthenticated, loadExams]);

  // Ajustar visão inicial do Admin ao logar
  useEffect(() => {
    if (!isAuthenticated) return;
    if (role === 'ADMIN') {
      setAdminView('admin');
    }
    setSelectedExamToReport(null);
  }, [role, isAuthenticated]);

  // Handler de abertura de upload (com suporte a arquivos pré-selecionados) - NUNCA para Médicos
  const handleOpenUpload = (files?: File[]) => {
    if (role === 'MEDICO_LAUDISTA') return; // Bloqueio estrito: Médicos não realizam envio de exames
    if (files && files.length > 0) {
      setInitialUploadFiles(files);
    } else {
      setInitialUploadFiles([]);
    }
    setIsUploadModalOpen(true);
  };

  // Handler de criação de novo(s) exame(s) via upload
  const handleExamCreated = async (newExam: Exam | Exam[]) => {
    const list = Array.isArray(newExam) ? newExam : [newExam];
    setExams(prev => [...list, ...prev]);

    let failedCount = 0;
    for (const e of list) {
      const ok = await saveExamToSupabase(e).catch(err => {
        console.warn('Erro ao sincronizar exame com a nuvem:', err);
        return false;
      });
      if (!ok && isSupabaseConfigured) {
        failedCount++;
      }
    }

    if (failedCount > 0) {
      alert(`Atenção: ${failedCount} exame(s) não puderam ser enviados para a nuvem (Supabase). Verifique sua conexão ou tamanho do arquivo e tente enviar novamente.`);
    }

    loadExams();
  };

  // Handler de cadastro de nova clínica pelo Admin
  const handleAddClinic = (newClinic: Clinic) => {
    setClinics(prev => [...prev, newClinic]);
  };

  // Handler de atualização de clínica existente pelo Admin
  const handleUpdateClinic = (updatedClinic: Clinic) => {
    setClinics(prev => prev.map(c => c.id === updatedClinic.id ? updatedClinic : c));
  };

  // Handler de exclusão de clínica pelo Admin
  const handleDeleteClinic = (clinicId: string) => {
    setClinics(prev => prev.filter(c => c.id !== clinicId));
  };

  // Handler de cadastro de novo médico laudista pelo Admin
  const handleAddDoctor = (newDoctor: UserProfile) => {
    setDoctors(prev => {
      const idx = prev.findIndex(d => d.id === newDoctor.id || (d.crm && d.crm === newDoctor.crm && d.uf === newDoctor.uf));
      if (idx >= 0) {
        const updated = [...prev];
        updated[idx] = { ...updated[idx], ...newDoctor };
        return updated;
      }
      return [...prev, newDoctor];
    });
  };

  // Handler de atualização de médico existente pelo Admin
  const handleUpdateDoctor = (updatedDoctor: UserProfile) => {
    setDoctors(prev => prev.map(d => d.id === updatedDoctor.id ? updatedDoctor : d));
  };

  // Handler de exclusão de médico laudista pelo Admin
  const handleDeleteDoctor = (doctorId: string) => {
    setDoctors(prev => prev.filter(d => d.id !== doctorId));
  };

  // Handler de exclusão de exame/laudo (EXCLUSIVO para perfil ADMIN)
  const handleDeleteExam = async (examId: string): Promise<{ success: boolean; error?: string }> => {
    if (role !== 'ADMIN') {
      return { success: false, error: 'Acesso negado: apenas o Administrador pode excluir laudos.' };
    }

    const result = await deleteExamFromSupabase(examId);
    if (!result.success) {
      return result;
    }

    setExams(prev => prev.filter(e => e.id !== examId));
    if (viewingReportExam?.id === examId) {
      setViewingReportExam(null);
    }
    if (selectedExamToReport?.id === examId) {
      setSelectedExamToReport(null);
    }
    loadExams();
    return { success: true };
  };

  // Abrir editor para laudar (Apenas Médicos ou Admin)
  const handleSelectExamToReport = (exam: Exam) => {
    if (role !== 'MEDICO_LAUDISTA' && role !== 'ADMIN') return; // Bloqueio estrito: Clínicas não laudam exames
    const doctorLabel = currentUser?.role === 'MEDICO_LAUDISTA'
      ? `${currentUser.name} (CRM ${currentUser.crm}-${currentUser.uf})`
      : 'Dr. Fernando Albuquerque (CRM 112.540-SP)';

    if (exam.status === 'PENDENTE') {
      const updated = exams.map(e => e.id === exam.id ? { ...e, status: 'EM_ANALISE' as const, lockedByDoctor: doctorLabel } : e);
      setExams(updated);
      setSelectedExamToReport({ ...exam, status: 'EM_ANALISE', lockedByDoctor: doctorLabel });
      if (isSupabaseConfigured && supabase) {
        supabase.from('exames').update({
          status: 'EM_ANALISE',
          bloqueado_em: new Date().toISOString()
        }).eq('id', exam.id).then(() => {});
      }
    } else {
      setSelectedExamToReport(exam);
    }
  };

  // Salvar laudo e assinatura
  const handleSaveReportAndSign = (examId: string, report: Report) => {
    const updated = exams.map(e => {
      if (e.id === examId) {
        return {
          ...e,
          status: 'LAUDADO' as const,
          report,
          remainingMinutes: 0
        };
      }
      return e;
    });

    setExams(updated);
    const completedExam =
      updated.find(e => e.id === examId) ||
      (selectedExamToReport && selectedExamToReport.id === examId
        ? { ...selectedExamToReport, status: 'LAUDADO' as const, report, remainingMinutes: 0 }
        : undefined);
    setSelectedExamToReport(null);

    if (completedExam) {
      setViewingReportExam(completedExam);
    }

    // Salvar laudo e assinatura no Supabase para que a clínica em outro computador veja imediatamente
    saveReportToSupabase(examId, report, currentUser?.id)
      .then(() => loadExams())
      .catch(err => console.warn('Erro ao salvar laudo na nuvem:', err));
  };

  // Enriquecer especialidade do médico a partir dos médicos carregados (evita join com perfis sujeito a RLS)
  const enrichExamDoctorSpecialty = (exam: Exam): Exam => {
    if (!exam.report || exam.report.doctorSpecialty) return exam;
    const matched = doctors.find(
      d => (exam.report?.doctorId && d.id === exam.report.doctorId) ||
           (exam.report?.doctorCrm && d.crm && d.crm === exam.report.doctorCrm)
    );
    if (!matched?.specialty) return exam;
    return {
      ...exam,
      report: {
        ...exam.report,
        doctorSpecialty: matched.specialty
      }
    };
  };

  // Download do PDF oficial completo com o traçado original do exame (carregamento dinâmico sob demanda)
  const handleDownloadPdf = async (exam: Exam) => {
    const enriched = enrichExamDoctorSpecialty(exam);
    if (!enriched.report) return;
    const { downloadCompleteLaudoPdf, generateLaudoPdf } = await import('./utils/pdfGenerator');
    try {
      await downloadCompleteLaudoPdf(enriched, enriched.report);
    } catch (err: any) {
      if (err && (err.name === 'AbortError' || err.code === 20)) {
        return;
      }
      console.warn('Fallback para download padrão jsPDF:', err);
      const doc = generateLaudoPdf(enriched, enriched.report);
      doc.save(`AM_Laudos_${enriched.patient.name.replace(/\s+/g, '_')}_${enriched.protocolNumber}.pdf`);
    }
  };

  // Visualizar laudo
  const handleViewReport = (exam: Exam) => {
    setViewingReportExam(enrichExamDoctorSpecialty(exam));
  };

  // Se o usuário não estiver autenticado, exibe a tela de Login
  if (!isAuthenticated) {
    return <LoginPage />;
  }

  return (
    <div className="telemed-app">
      {/* Header Fixo Global */}
      <Header
        currentView={currentView}
        onViewChange={(view) => {
          setSelectedExamToReport(null);
          // Apenas o Administrador pode alternar entre telas de outros perfis
          if (role === 'ADMIN') {
            setAdminView(view);
          }
        }}
        exams={exams}
        onOpenUpload={() => handleOpenUpload()}
      />

      {/* Conteúdo Principal com Blindagem Estrita */}
      <main className="main-content-layout">
        {selectedExamToReport && (role === 'MEDICO_LAUDISTA' || role === 'ADMIN') ? (
          <ReportEditor
            exam={selectedExamToReport}
            onBackToQueue={() => setSelectedExamToReport(null)}
            onSaveReportAndSign={handleSaveReportAndSign}
          />
        ) : (
          <>
            {/* 1. Painel Administrativo: APENAS ADMIN */}
            {role === 'ADMIN' && currentView === 'admin' && (
              <AdminDashboard
                clinics={clinics}
                exams={exams}
                doctors={doctors}
                onAddClinic={handleAddClinic}
                onUpdateClinic={handleUpdateClinic}
                onDeleteClinic={handleDeleteClinic}
                onAddDoctor={handleAddDoctor}
                onUpdateDoctor={handleUpdateDoctor}
                onDeleteDoctor={handleDeleteDoctor}
                onDeleteExam={handleDeleteExam}
                onViewReport={handleViewReport}
              />
            )}

            {/* 2. Central de Laudos: APENAS Médicos Laudistas (e Admin em modo auditoria) */}
            {(role === 'MEDICO_LAUDISTA' || (role === 'ADMIN' && currentView === 'laudista')) && (
              <DemandQueue
                exams={exams}
                onSelectExamToReport={handleSelectExamToReport}
                onViewFinishedReport={handleViewReport}
              />
            )}

            {/* 3. Portal das Clínicas: APENAS Clínicas (e Admin em modo auditoria) */}
            {(role === 'TECNICO_CLINICA' || (role === 'ADMIN' && currentView === 'clinica')) && (
              <ClinicDashboard
                exams={
                  // Se for clínica, filtra rigorosamente apenas os exames pertencentes à respectiva clínica logada
                  role === 'TECNICO_CLINICA'
                    ? exams.filter(e => {
                        if (currentUser?.clinicId && e.clinicId === currentUser.clinicId) return true;
                        if (currentUser?.clinicName && e.clinicName?.toLowerCase() === currentUser.clinicName.toLowerCase()) return true;
                        if (currentUser?.name && e.clinicName?.toLowerCase() === currentUser.name.toLowerCase()) return true;
                        return false;
                      })
                    : exams
                }
                onOpenUpload={handleOpenUpload}
                onViewReport={handleViewReport}
                onDownloadPdf={handleDownloadPdf}
              />
            )}
          </>
        )}
      </main>

      {/* Modal de Captura e Upload */}
      <ExamUploadModal
        isOpen={isUploadModalOpen}
        onClose={() => {
          setIsUploadModalOpen(false);
          setInitialUploadFiles([]);
        }}
        clinics={clinics}
        initialFiles={initialUploadFiles}
        onExamCreated={handleExamCreated}
      />

      {/* Modal de Visualização de Laudo e Exportação */}
      <ReportViewModal
        isOpen={!!viewingReportExam}
        onClose={() => setViewingReportExam(null)}
        exam={viewingReportExam}
      />
    </div>
  );
}

export function App() {
  return (
    <AuthProvider>
      <MainAppContent />
    </AuthProvider>
  );
}

export default App;
