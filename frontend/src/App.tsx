import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Clock,
  Download,
  History,
  LogOut,
  Monitor,
  Moon,
  Pause,
  Play,
  Plus,
  Radio,
  RefreshCw,
  Search,
  Server,
  Sun,
  X,
} from 'lucide-react';
import { api, ApiError } from './api';
import { useTheme } from './hooks/useTheme';
import { useTvAutoScroll } from './hooks/useTvAutoScroll';
import {
  ArtiaContextResult,
  ArtiaPendingActivity,
  ArtiaTeamMember,
  ArtiaTeamOption,
  Atividade,
  avaliarPrazoAtividade,
  STATUS_LABELS,
  StatusAtividade,
  TIPO_LABELS,
  TipoAtividade,
  Usuario,
} from './types';
import { LoginScreen } from './components/LoginScreen';
import { RegisterScreen } from './components/RegisterScreen';
import { FlowSyncLogo } from './components/FlowSyncLogo';
import { UserAvatar } from './components/UserAvatar';
import { ProfilePhotoModal } from './components/ProfilePhotoModal';
import { ApontamentoHorasModal } from './components/ApontamentoHorasModal';
import { AtividadesConcluidasPanel } from './components/AtividadesConcluidasPanel';
import { BarraProgressoHorasMensal } from './components/BarraProgressoHorasMensal';
import { CalendarioApontamentosPanel } from './components/CalendarioApontamentosPanel';
import { ComentariosAtividadeModal } from './components/ComentariosAtividadeModal';
import { ConectividadeMenuWidget } from './components/ConectividadeMenuWidget';
import { ImportArtiaModal } from './components/ImportArtiaModal';
import { MeusApontamentosPanel } from './components/MeusApontamentosPanel';
import { PaineisPanel } from './components/PaineisPanel';
import { SprintHorasPanel } from './components/SprintHorasPanel';
import {
  ATIVIDADES_GRID_COLS,
  ATIVIDADES_GRID_COLS_TV,
  AtividadeCard,
  STATUS_VISUAL,
} from './components/AtividadeCard';
import { AtividadeFormModal } from './components/AtividadeFormModal';
import { AuditLogsPanel } from './components/AuditLogsPanel';

const STATUS_ORDER: StatusAtividade[] = [
  'PROCESSO_VALIDACAO',
  'ANDAMENTO',
  'ESPERA',
  'CONCLUIDO',
];

const STATUS_PILL_SHORT: Record<StatusAtividade, string> = {
  PROCESSO_VALIDACAO: 'Validação',
  ANDAMENTO: 'Andamento',
  ESPERA: 'Espera',
  CONCLUIDO: 'Concluído',
};

// Tempos do carrossel estilo painel de ônibus
const TV_OVERVIEW_SECONDS = 300; // 5 minutos — Visão Geral (Todos os Colaboradores)
const TV_COLLAB_SECONDS = 30; // 30 segundos por colaborador
const TV_POLL_INTERVAL_MS = 15000; // Atualização automática em segundo plano (15s)

function mapArtiaStatus(statusArtia: string): StatusAtividade {
  if (/valida|homolog|teste/i.test(statusArtia)) return 'PROCESSO_VALIDACAO';
  if (/andamento|execu|desenvolv|build/i.test(statusArtia)) return 'ANDAMENTO';
  if (/conclu/i.test(statusArtia)) return 'CONCLUIDO';
  return 'ESPERA';
}

function extrairArtiaIdDeLink(link: string | null): string | null {
  if (!link) return null;
  const m = link.match(/(\d+)(?:\/?$|\?)/);
  return m ? m[1] : null;
}

function artiaItemParaAtividade(
  item: ArtiaPendingActivity,
  fallbackNome: string,
  fallbackPerfil: Usuario['perfil'],
  atualizadoEm: string
): Atividade {
  const respNome = item.responsavelArtia || fallbackNome;
  const resp: Usuario = {
    id: `artia-user:${respNome}`,
    nome: respNome,
    perfil: fallbackPerfil,
    fotoPerfilUrl: null,
  };
  const descParts = [
    item.pasta ? `Pasta: ${item.pasta}` : null,
    `Artia: ${item.statusArtia}`,
    item.prazoEstimado ? `Prazo: ${item.prazoEstimado}` : null,
    item.esforcoReal ? `${item.esforcoReal.toFixed(1)}h` : null,
  ].filter(Boolean);

  return {
    id: `artia:${item.artiaActivityId}`,
    titulo: item.titulo,
    descricao: descParts.join(' • '),
    tipo: 'TRANSFORMACAO_DIGITAL',
    status: mapArtiaStatus(item.statusArtia),
    ambiente: null,
    linkArtia: item.linkArtia,
    linkGlpi: item.linkGlpi,
    linkCommit: null,
    syncArtiaAtualizado: true,
    syncGlpiAtualizado: Boolean(item.linkGlpi),
    artiaSyncStatus: 'SINCRONIZADO',
    artiaLastSyncAt: atualizadoEm,
    artiaSyncError: null,
    artiaFolderId: item.folderId,
    artiaCustomStatusId: item.customStatusId ?? null,
    artiaStatusName: item.statusArtia,
    prazoEstimado: item.prazoEstimado ?? null,
    responsavelId: resp.id,
    ultimaAtualizacaoPorId: resp.id,
    ultimaAtualizacaoEm: atualizadoEm,
    criadoEm: atualizadoEm,
    atualizadoEm,
    responsavel: resp,
    ultimaAtualizacaoPor: resp,
  };
}

export function App() {
  const { theme, toggleTheme } = useTheme();

  const [usuario, setUsuario] = useState<Usuario | null>(null);
  const [checkingAuth, setCheckingAuth] = useState(true);
  const [authView, setAuthView] = useState<'login' | 'register'>('login');

  const [aba, setAba] = useState<
    'atividades' | 'paineis' | 'calendario' | 'apontamentos' | 'sprints' | 'logs'
  >('atividades');
  const [calendarioModoEquipeInicial, setCalendarioModoEquipeInicial] = useState(false);
  const [dataApontamentoInicial, setDataApontamentoInicial] = useState<string | null>(null);
  const [totalConcluidasArtia, setTotalConcluidasArtia] = useState<number | null>(null);
  const [realtimeVersion, setRealtimeVersion] = useState(0);
  const [atividades, setAtividades] = useState<Atividade[]>([]);
  const [equipe, setEquipe] = useState<Usuario[]>([]);
  const [artiaEquipe, setArtiaEquipe] = useState<ArtiaTeamMember[]>([]);
  const [artiaEquipesDisponiveis, setArtiaEquipesDisponiveis] = useState<ArtiaTeamOption[]>([]);
  const [artiaTeamId, setArtiaTeamId] = useState('');
  const [artiaAtividades, setArtiaAtividades] = useState<Atividade[]>([]);
  const [artiaContexto, setArtiaContexto] = useState<ArtiaContextResult | null>(null);
  const [realtimeOnline, setRealtimeOnline] = useState(false);
  const [artiaMembrosPorAtividade, setArtiaMembrosPorAtividade] = useState<
    Record<string, string[]>
  >({});
  const [loadingLista, setLoadingLista] = useState(false);

  // Filtros manuais
  const [busca, setBusca] = useState('');
  const [filtroTipo, setFiltroTipo] = useState('');
  const [filtroStatus, setFiltroStatus] = useState('');
  const [filtroAmbiente, setFiltroAmbiente] = useState('');
  const [filtroResponsavel, setFiltroResponsavel] = useState('');
  const [filtroPendencia, setFiltroPendencia] = useState('');

  // Modo TV / Telão & Carrossel Automático
  const [tvMode, setTvMode] = useState(false);
  const [tvAutoPlay, setTvAutoPlay] = useState(false);
  const [tvStageIndex, setTvStageIndex] = useState(0);
  const [tvSecondsLeft, setTvSecondsLeft] = useState(TV_OVERVIEW_SECONDS);

  // Modal e ações
  const [modalAberto, setModalAberto] = useState(false);
  const [atividadeEditando, setAtividadeEditando] = useState<Atividade | null>(null);
  const [atividadeLogsAlvo, setAtividadeLogsAlvo] = useState<Atividade | null>(null);
  const [modalFotoAberto, setModalFotoAberto] = useState(false);
  const [modalHorasAberto, setModalHorasAberto] = useState(false);
  const [modalImportArtiaAberto, setModalImportArtiaAberto] = useState(false);
  const [atividadeHorasAlvo, setAtividadeHorasAlvo] = useState<Atividade | null>(null);
  const [atividadeComentarioAlvo, setAtividadeComentarioAlvo] = useState<Atividade | null>(
    null
  );
  const [syncingId, setSyncingId] = useState<string | null>(null);
  const [updatingStatusId, setUpdatingStatusId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ tipo: 'ok' | 'erro'; texto: string } | null>(
    null
  );

  const isTechLead = usuario?.perfil === 'TECH_LEAD';
  const isTvUser = usuario?.perfil === 'TV';
  const canViewAll = Boolean(isTechLead || isTvUser);

  // Lista de funcionários usada na rotação de 30s (prioriza equipe configurada do Artia quando presente)
  const colaboradoresRotacao = useMemo(() => {
    if (artiaEquipe.length > 0) {
      return artiaEquipe.map<Usuario>((m) => ({
        id: `artia-user:${m.nome}`,
        nome: m.nome,
        perfil: m.perfil,
        fotoPerfilUrl: null,
      }));
    }
    const colabs = equipe.filter((m) => m.perfil === 'COLABORADOR');
    return colabs.length > 0 ? colabs : equipe.filter((m) => m.perfil !== 'TV');
  }, [artiaEquipe, equipe]);

  const totalTvStages = 1 + colaboradoresRotacao.length;
  const effectiveTvStageIndex =
    tvStageIndex < totalTvStages ? tvStageIndex : 0;
  const activeTvColab =
    effectiveTvStageIndex > 0
      ? colaboradoresRotacao[effectiveTvStageIndex - 1] ?? null
      : null;
  const currentStageDuration =
    effectiveTvStageIndex === 0 ? TV_OVERVIEW_SECONDS : TV_COLLAB_SECONDS;

  const isTvDisplay = (isTvUser || tvMode) && aba === 'atividades';
  const isCarouselDriving = isTvDisplay && tvAutoPlay;

  // Assinatura leve dos dados exibidos para reiniciar o scroll apenas quando houver mudança real
  const tvScrollResetKey = useMemo(() => {
    const ids = atividades
      .map((a) => `${a.id}:${a.status}:${a.ultimaAtualizacaoEm}`)
      .join('|');
    return `${effectiveTvStageIndex}::${ids}`;
  }, [effectiveTvStageIndex, atividades]);

  // Referência do contêiner interno de atividades (scroll isolado no Modo TV)
  const tvListContainerRef = useRef<HTMLDivElement | null>(null);

  useTvAutoScroll({
    containerRef: tvListContainerRef,
    enabled: isCarouselDriving,
    resetKey: tvScrollResetKey,
  });

  useEffect(() => {
    api
      .me()
      .then((res) => {
        setUsuario(res.usuario);
        if (res.usuario.perfil === 'TV') {
          setTvMode(true);
          setTvAutoPlay(true);
          setTvStageIndex(0);
          setTvSecondsLeft(TV_OVERVIEW_SECONDS);
          setAba('atividades');
        }
      })
      .catch(() => setUsuario(null))
      .finally(() => setCheckingAuth(false));
  }, []);

  const carregarAtividades = useCallback(
    async (silencioso = false) => {
      if (!usuario) return;
      if (!silencioso) setLoadingLista(true);
      try {
        const filters: Record<string, string> = isCarouselDriving
          ? {}
          : {
              busca,
              tipo: filtroTipo,
              status: filtroStatus,
              ambiente: filtroAmbiente,
              responsavelId:
                isTechLead && !filtroResponsavel.startsWith('artia-user:')
                  ? filtroResponsavel
                  : '',
              pendencia: isTechLead ? filtroPendencia : '',
            };

        const res = await api.listarAtividades(filters);
        setAtividades(res.atividades);
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) {
          setUsuario(null);
        }
      } finally {
        if (!silencioso) setLoadingLista(false);
      }
    },
    [
      usuario,
      isCarouselDriving,
      busca,
      filtroTipo,
      filtroStatus,
      filtroAmbiente,
      isTechLead,
      filtroResponsavel,
      filtroPendencia,
    ]
  );

  const carregarEquipe = useCallback(async () => {
    if (!usuario || !canViewAll) {
      setEquipe([]);
      return;
    }
    try {
      const res = await api.listarUsuarios();
      setEquipe(res.usuarios);
    } catch {
      setEquipe([]);
    }
  }, [usuario, canViewAll]);

  const carregarArtia = useCallback(
    async (forceRefresh = false) => {
      if (!usuario) return;
      try {
        const contextoPromise = api
          .obterContextoArtia(forceRefresh)
          .then((ctx) => {
            setArtiaContexto(ctx);
            return ctx;
          })
          .catch(() => null);

        if (canViewAll) {
          const [res] = await Promise.all([
            api.listarEquipeArtia(forceRefresh, artiaTeamId || undefined),
            contextoPromise,
          ]);
          setArtiaEquipe(res.membros);
          setArtiaEquipesDisponiveis(res.equipesDisponiveis ?? []);
          if (!artiaTeamId && res.equipeAtivaId) {
            setArtiaTeamId(res.equipeAtivaId);
          }
          const mapaMembros: Record<string, string[]> = {};
          for (const m of res.membros) {
            const memberId = `artia-user:${m.nome}`;
            for (const a of m.atividades) {
              const key = `artia:${a.artiaActivityId}`;
              (mapaMembros[key] ??= []).push(memberId);
            }
          }
          setArtiaMembrosPorAtividade(mapaMembros);
          setArtiaAtividades(
            res.atividadesGerais.map((a) =>
              artiaItemParaAtividade(a, 'Equipe', 'COLABORADOR', res.atualizadoEm)
            )
          );
        } else {
          const ctx = await contextoPromise;
          const agora = new Date().toISOString();
          setArtiaEquipe([]);
          setArtiaMembrosPorAtividade({});
          if (ctx) {
            setArtiaAtividades(
              ctx.atividades.map((a) =>
                artiaItemParaAtividade(a, usuario.nome, usuario.perfil, agora)
              )
            );
          } else {
            const res = await api.listarPendentesArtia();
            setArtiaAtividades(
              res.atividades.map((a) =>
                artiaItemParaAtividade(a, usuario.nome, usuario.perfil, agora)
              )
            );
          }
        }
      } catch {
        // Falha temporária no Artia não bloqueia o painel principal
      }
    },
    [usuario, canViewAll, artiaTeamId]
  );

  const carregarAtividadesRef = useRef(carregarAtividades);
  const carregarArtiaRef = useRef(carregarArtia);
  useEffect(() => {
    carregarAtividadesRef.current = carregarAtividades;
  }, [carregarAtividades]);
  useEffect(() => {
    carregarArtiaRef.current = carregarArtia;
  }, [carregarArtia]);

  // Busca local (Neon) reage aos filtros; Artia e Equipe só recarregam ao trocar usuário/perfil ou em eventos reais
  useEffect(() => {
    if (!usuario) return;
    carregarAtividades(false);
  }, [usuario, carregarAtividades]);

  useEffect(() => {
    if (!usuario) return;
    carregarEquipe();
    carregarArtia(false);
  }, [usuario?.id, canViewAll, carregarEquipe, carregarArtia]);

  // Atualização em tempo real via Server-Sent Events (/api/events) — conexão estável por sessão
  useEffect(() => {
    if (!usuario?.id || typeof EventSource === 'undefined') {
      setRealtimeOnline(false);
      return;
    }

    let debounceTimer: number | null = null;
    const scheduleRefresh = (refreshArtia: boolean) => {
      if (debounceTimer !== null) window.clearTimeout(debounceTimer);
      debounceTimer = window.setTimeout(() => {
        carregarAtividadesRef.current(true);
        if (refreshArtia) carregarArtiaRef.current(true);
      }, 300);
    };

    const es = new EventSource('/api/events', { withCredentials: true });
    es.addEventListener('connected', () => setRealtimeOnline(true));
    es.onopen = () => setRealtimeOnline(true);
    es.onerror = () => setRealtimeOnline(false);
    es.addEventListener('atividade_atualizada', () => scheduleRefresh(false));
    es.addEventListener('apontamento_criado', () => {
      scheduleRefresh(true);
      setRealtimeVersion((v) => v + 1);
    });
    es.addEventListener('artia_atualizado', () => {
      scheduleRefresh(true);
      setRealtimeVersion((v) => v + 1);
    });
    es.addEventListener('calendario_atualizado', () => {
      setRealtimeVersion((v) => v + 1);
    });

    const handleFocus = () => {
      if (document.visibilityState === 'visible') {
        carregarAtividadesRef.current(true);
        carregarArtiaRef.current(false);
      }
    };
    document.addEventListener('visibilitychange', handleFocus);

    return () => {
      if (debounceTimer !== null) window.clearTimeout(debounceTimer);
      document.removeEventListener('visibilitychange', handleFocus);
      es.close();
      setRealtimeOnline(false);
    };
  }, [usuario?.id]);

  // Polling contínuo em segundo plano no Modo TV (sem exigir F5)
  useEffect(() => {
    if (!usuario || !(isTvUser || tvMode)) return;
    const intervalId = window.setInterval(() => {
      carregarAtividades(true);
      carregarEquipe();
      carregarArtia();
    }, TV_POLL_INTERVAL_MS);

    return () => window.clearInterval(intervalId);
  }, [usuario, isTvUser, tvMode, carregarAtividades, carregarEquipe, carregarArtia]);

  // Temporizador do carrossel automático (5 min geral + 30s por colaborador)
  useEffect(() => {
    if (!isCarouselDriving) return;

    const timerId = window.setInterval(() => {
      setTvSecondsLeft((prev) => {
        if (prev > 1) return prev - 1;
        const nextStage = (effectiveTvStageIndex + 1) % totalTvStages;
        setTvStageIndex(nextStage);
        return nextStage === 0 ? TV_OVERVIEW_SECONDS : TV_COLLAB_SECONDS;
      });
    }, 1000);

    return () => window.clearInterval(timerId);
  }, [isCarouselDriving, effectiveTvStageIndex, totalTvStages]);

  function handleLoginSuccess(u: Usuario) {
    setUsuario(u);
    setAba('atividades');
    if (u.perfil === 'TV') {
      setTvMode(true);
      setTvAutoPlay(true);
      setTvStageIndex(0);
      setTvSecondsLeft(TV_OVERVIEW_SECONDS);
    } else {
      setTvMode(false);
      setTvAutoPlay(false);
    }
  }

  async function handleLogout() {
    await api.logout().catch(() => {});
    setUsuario(null);
    setAtividades([]);
    setEquipe([]);
    setArtiaEquipe([]);
    setArtiaAtividades([]);
    setArtiaContexto(null);
    setTotalConcluidasArtia(null);
    setRealtimeOnline(false);
    setArtiaMembrosPorAtividade({});
    setTvMode(false);
    setTvAutoPlay(false);
    setAba('atividades');
  }

  function ativarModoTvTechLead() {
    setAba('atividades');
    setTvMode(true);
    setTvAutoPlay(true);
    setTvStageIndex(0);
    setTvSecondsLeft(TV_OVERVIEW_SECONDS);
  }

  function sairModoTvTechLead() {
    setTvMode(false);
    setTvAutoPlay(false);
  }

  function togglePausaTv() {
    if (isTvUser) return;
    setTvAutoPlay((prev) => {
      const next = !prev;
      if (next) setAba('atividades');
      return next;
    });
  }

  function irParaEtapaTv(delta: number) {
    const next = (effectiveTvStageIndex + delta + totalTvStages) % totalTvStages;
    setTvStageIndex(next);
    setTvSecondsLeft(next === 0 ? TV_OVERVIEW_SECONDS : TV_COLLAB_SECONDS);
  }

  async function handleSyncArtia(atividade: Atividade) {
    setSyncingId(atividade.id);
    setFeedback(null);
    try {
      const res = await api.sincronizarArtia(atividade.id);
      setAtividades((prev) =>
        prev.map((a) => (a.id === res.atividade.id ? res.atividade : a))
      );
      setFeedback({
        tipo: 'ok',
        texto: `Atividade "${atividade.titulo}" sincronizada com o Artia com sucesso.`,
      });
    } catch (err) {
      await carregarAtividades(true);
      setFeedback({
        tipo: 'erro',
        texto:
          err instanceof ApiError
            ? `Falha ao sincronizar com o Artia: ${err.message}`
            : 'Falha ao sincronizar com o Artia.',
      });
    } finally {
      setSyncingId(null);
    }
  }

  async function handleChangeArtiaStatus(
    atividade: Atividade,
    customStatusId: number
  ) {
    const artiaId = atividade.id.startsWith('artia:')
      ? atividade.id.replace(/^artia:/, '')
      : extrairArtiaIdDeLink(atividade.linkArtia);
    if (!artiaId) return;

    setUpdatingStatusId(atividade.id);
    setFeedback(null);
    try {
      const res = await api.alterarStatusAtividadeArtia(artiaId, {
        customStatusId,
        folderId: atividade.artiaFolderId ?? null,
      });
      await Promise.all([carregarAtividades(true), carregarArtia(true)]);
      setRealtimeVersion((v) => v + 1);
      setFeedback({
        tipo: 'ok',
        texto: res.aviso
          ? `Status de "${atividade.titulo}" atualizado no Artia para "${res.statusName}". ${res.aviso}`
          : `Status de "${atividade.titulo}" atualizado no Artia para "${res.statusName}".`,
      });
    } catch (err) {
      setFeedback({
        tipo: 'erro',
        texto:
          err instanceof ApiError
            ? `Não foi possível alterar o status no Artia: ${err.message}`
            : 'Não foi possível alterar o status no Artia.',
      });
    } finally {
      setUpdatingStatusId(null);
    }
  }

  async function handleChangeLocalStatus(
    atividade: Atividade,
    novoStatus: StatusAtividade
  ) {
    if (novoStatus === atividade.status) return;
    setUpdatingStatusId(atividade.id);
    setFeedback(null);
    try {
      const res = await api.atualizarAtividade(atividade.id, { status: novoStatus });
      await Promise.all([
        carregarAtividades(true),
        atividade.linkArtia ? carregarArtia(true) : Promise.resolve(),
      ]);
      if (res.avisoArtia) {
        setFeedback({
          tipo: 'erro',
          texto: `Status salvo no T+Fluxo (${STATUS_LABELS[novoStatus]}), mas houve aviso no Artia: ${res.avisoArtia}`,
        });
      } else if (res.artiaStatusAtualizado) {
        setFeedback({
          tipo: 'ok',
          texto: `Status de "${atividade.titulo}" alterado para ${STATUS_LABELS[novoStatus]} e refletido no Artia (${res.artiaStatusAtualizado}).`,
        });
      } else {
        setFeedback({
          tipo: 'ok',
          texto: `Status de "${atividade.titulo}" alterado para ${STATUS_LABELS[novoStatus]}.`,
        });
      }
    } catch (err) {
      setFeedback({
        tipo: 'erro',
        texto:
          err instanceof ApiError
            ? err.message
            : 'Não foi possível alterar o status da atividade.',
      });
    } finally {
      setUpdatingStatusId(null);
    }
  }

  function handleSaved(
    salva: Atividade,
    extras?: { artiaStatusAtualizado?: string | null; avisoArtia?: string | null }
  ) {
    setModalAberto(false);
    setAtividadeEditando(null);
    carregarAtividades(true);
    if (salva.linkArtia) {
      carregarArtia(true);
    }
    if (extras?.avisoArtia) {
      setFeedback({
        tipo: 'erro',
        texto: `Atividade "${salva.titulo}" salva localmente, mas com aviso no Artia: ${extras.avisoArtia}`,
      });
    } else if (salva.artiaSyncStatus === 'ERRO') {
      setFeedback({
        tipo: 'erro',
        texto:
          'Atividade salva localmente, mas a sincronização automática com o Artia falhou. Use "Sincronizar" para reenviar.',
      });
    } else if (extras?.artiaStatusAtualizado) {
      setFeedback({
        tipo: 'ok',
        texto: `Atividade "${salva.titulo}" salva e status refletido no Artia (${extras.artiaStatusAtualizado}).`,
      });
    } else {
      setFeedback({
        tipo: 'ok',
        texto: `Atividade "${salva.titulo}" salva com sucesso.`,
      });
    }
  }

  function limparFiltros() {
    setBusca('');
    setFiltroTipo('');
    setFiltroStatus('');
    setFiltroAmbiente('');
    setFiltroResponsavel('');
    setFiltroPendencia('');
  }

  if (checkingAuth) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background dark:bg-[#0E1922] text-outline text-sm">
        Verificando sessão segura...
      </div>
    );
  }

  if (!usuario) {
    if (authView === 'register') {
      return (
        <RegisterScreen
          onRegisterSuccess={(u) => {
            setAuthView('login');
            handleLoginSuccess(u);
          }}
          onBackToLogin={() => setAuthView('login')}
          theme={theme}
          onToggleTheme={toggleTheme}
        />
      );
    }

    return (
      <LoginScreen
        onLoginSuccess={handleLoginSuccess}
        onOpenRegister={() => setAuthView('register')}
        theme={theme}
        onToggleTheme={toggleTheme}
      />
    );
  }

  // A API não manda mais a foto (base64, até ~200KB) dentro de cada atividade:
  // ela vem uma vez por pessoa, da lista da equipe e do usuário logado.
  const fotoPorUsuario = new Map(equipe.map((u) => [u.id, u.fotoPerfilUrl ?? null]));
  fotoPorUsuario.set(usuario.id, usuario.fotoPerfilUrl ?? null);
  const comFoto = <T extends { id: string }>(u: T): T & { fotoPerfilUrl: string | null } => ({
    ...u,
    fotoPerfilUrl: fotoPorUsuario.get(u.id) ?? null,
  });

  // Mescla atividades do Neon com as pendentes do Artia (somente leitura, sem duplicar por ID Artia)
  const artiaPorId = new Map(
    artiaAtividades.map((a) => [a.id.replace(/^artia:/, ''), a])
  );
  const atividadesEnriquecidas = atividades.map((a) => {
    const artiaId = extrairArtiaIdDeLink(a.linkArtia);
    const matchArtia = artiaId ? artiaPorId.get(artiaId) : undefined;
    if (!matchArtia) return a;
    return {
      ...a,
      artiaFolderId: a.artiaFolderId ?? matchArtia.artiaFolderId ?? null,
      artiaCustomStatusId: a.artiaCustomStatusId ?? matchArtia.artiaCustomStatusId ?? null,
      artiaStatusName: a.artiaStatusName ?? matchArtia.artiaStatusName ?? null,
      prazoEstimado: a.prazoEstimado ?? matchArtia.prazoEstimado ?? null,
    };
  });

  const idsArtiaNoBanco = new Set(
    atividadesEnriquecidas
      .map((a) => extrairArtiaIdDeLink(a.linkArtia))
      .filter((id): id is string => Boolean(id))
  );
  const artiaFiltradas = artiaAtividades.filter((a) => {
    const artiaId = a.id.replace(/^artia:/, '');
    if (idsArtiaNoBanco.has(artiaId)) return false;
    if (isCarouselDriving) return true;
    if (busca.trim()) {
      const q = busca.trim().toLowerCase();
      if (
        !a.titulo.toLowerCase().includes(q) &&
        !(a.descricao ?? '').toLowerCase().includes(q)
      ) {
        return false;
      }
    }
    if (filtroTipo && a.tipo !== filtroTipo) return false;
    if (filtroStatus && a.status !== filtroStatus) return false;
    if (filtroAmbiente && a.ambiente !== filtroAmbiente) return false;
    if (isTechLead && filtroResponsavel) {
      const membrosDaAtividade = artiaMembrosPorAtividade[a.id] ?? [];
      if (
        a.responsavelId !== filtroResponsavel &&
        !membrosDaAtividade.includes(filtroResponsavel)
      ) {
        return false;
      }
    }
    if (isTechLead && filtroPendencia) {
      if (filtroPendencia === 'em_validacao' && a.status !== 'PROCESSO_VALIDACAO') return false;
      if (filtroPendencia === 'sem_commit') return false;
      if (filtroPendencia === 'sync_artia_erro') return false;
      if (filtroPendencia === 'sync_dupla_pendente') return false;
    }
    return true;
  });

  const atividadesBancoFiltradas =
    isTechLead && !isCarouselDriving && filtroResponsavel.startsWith('artia-user:')
      ? []
      : atividadesEnriquecidas;

  const todasAtividades = [...atividadesBancoFiltradas, ...artiaFiltradas];

  // Lista unificada (banco + Artia direto + atividade alvo concluída se aberta fora da lista ativa)
  const atividadesComArtiaBase = [
    ...atividadesEnriquecidas.filter((a) => Boolean(a.linkArtia)),
    ...artiaAtividades.filter((a) => !idsArtiaNoBanco.has(a.id.replace(/^artia:/, ''))),
  ];
  const atividadesComArtiaModal =
    atividadeHorasAlvo &&
    atividadeHorasAlvo.linkArtia &&
    !atividadesComArtiaBase.some((a) => a.id === atividadeHorasAlvo.id)
      ? [atividadeHorasAlvo, ...atividadesComArtiaBase]
      : atividadesComArtiaBase;

  const atividadesExibidas = (
    isCarouselDriving && activeTvColab
      ? todasAtividades.filter((a) =>
          a.id.startsWith('artia:')
            ? (artiaMembrosPorAtividade[a.id] ?? []).includes(activeTvColab.id)
            : a.responsavelId === activeTvColab.id
        )
      : todasAtividades
  ).map((a) => ({
    ...a,
    responsavel: comFoto(a.responsavel),
    ultimaAtualizacaoPor: comFoto(a.ultimaAtualizacaoPor),
  }));

  const totalAtividades = atividadesExibidas.length;
  const totalEmValidacao = atividadesExibidas.filter(
    (a) => a.status === 'PROCESSO_VALIDACAO'
  ).length;
  const prazosResumo = atividadesExibidas.reduce(
    (acc, a) => {
      const p = avaliarPrazoAtividade(a.prazoEstimado, a.status);
      if (p.situacao === 'ATRASADA') acc.atrasadas += 1;
      else if (p.situacao === 'VENCE_HOJE') acc.venceHoje += 1;
      else if (p.situacao === 'NO_PRAZO') acc.noPrazo += 1;
      else acc.semPrazo += 1;
      return acc;
    },
    { atrasadas: 0, venceHoje: 0, noPrazo: 0, semPrazo: 0 }
  );
  const totalArtiaEGlpi = atividadesExibidas.filter(
    (a) => Boolean(a.linkArtia) && Boolean(a.linkGlpi)
  ).length;
  const taxaSyncArtiaGlpi =
    totalAtividades > 0
      ? `${Math.round((totalArtiaEGlpi / totalAtividades) * 100)}%`
      : '—';

  const activeFiltersCount = [
    filtroTipo,
    filtroStatus,
    filtroAmbiente,
    isTechLead ? filtroResponsavel : '',
    isTechLead ? filtroPendencia : '',
  ].filter(Boolean).length;

  // Oculta seções de status vazias (0 atividades)
  const nonEmptyStatusGroups = STATUS_ORDER.map((statusKey) => ({
    statusKey,
    itens: atividadesExibidas.filter((a) => a.status === statusKey),
  })).filter((g) => g.itens.length > 0);

  const progressPercent = Math.min(
    100,
    Math.max(
      0,
      ((currentStageDuration - tvSecondsLeft) / currentStageDuration) * 100
    )
  );

  const panelReadOnly = isTvUser || (tvMode && tvAutoPlay);
  const tvLarge = isTvDisplay;
  const containerWidthClass = tvLarge
    ? 'w-full max-w-none px-5 sm:px-8 xl:px-12'
    : 'max-w-7xl w-full mx-auto px-4 sm:px-6';
  const activeGridCols = tvLarge
    ? ATIVIDADES_GRID_COLS_TV
    : ATIVIDADES_GRID_COLS;

  return (
    <div
      className={`${
        tvLarge ? 'h-screen overflow-hidden' : 'min-h-screen overflow-x-hidden'
      } bg-background dark:bg-[#0E1922] text-on-background dark:text-[#F0F5F8] flex flex-col transition-colors`}
    >
      {/* TopNavBar (TASCOM Design System V1.0 — T+Fluxo) */}
      <header className="bg-surface dark:bg-[#15232F] border-b border-outline-variant/50 dark:border-[#2C4457] sticky top-0 z-30 shrink-0 shadow-xs transition-colors">
        <div
          className={`${containerWidthClass} ${
            tvLarge ? 'h-18' : 'h-15'
          } flex flex-nowrap items-center justify-between gap-2`}
        >
          {/* Marca TASCOM + T+Fluxo + Navegação de Ambiente / Seções */}
          <div className="flex items-center gap-2 lg:gap-3 min-w-0 shrink-0">
            <button
              type="button"
              onClick={() => {
                setAba('atividades');
                setFiltroAmbiente('');
              }}
              className="flex flex-col items-start cursor-pointer group shrink-0"
            >
              <FlowSyncLogo
                variant="wordmark"
                className={tvLarge ? 'h-9' : 'h-7'}
              />
              {isTvUser && (
                <span className="text-[10px] uppercase tracking-[1px] text-outline dark:text-[#9AB3C4] block mt-0.5">
                  Modo TV · Telão
                </span>
              )}
            </button>

            {!isTvUser && !panelReadOnly && (
              <nav className="hidden md:flex items-center gap-1 shrink-0">
                <button
                  onClick={() => {
                    setAba('atividades');
                    setFiltroAmbiente('');
                  }}
                  className={`whitespace-nowrap px-2.5 py-1.5 rounded-lg text-xs xl:text-sm transition cursor-pointer ${
                    aba === 'atividades'
                      ? 'font-bold text-primary dark:text-inverse-primary bg-surface-container dark:bg-[#203342]'
                      : 'font-medium text-on-surface-variant dark:text-[#9AB3C4] hover:bg-surface-container dark:hover:bg-[#203342]'
                  }`}
                >
                  Acompanhar atividades
                </button>
                <button
                  onClick={() => {
                    if (tvAutoPlay) setTvAutoPlay(false);
                    setAba('paineis');
                  }}
                  className={`whitespace-nowrap px-2.5 py-1.5 rounded-lg text-xs xl:text-sm transition cursor-pointer ${
                    aba === 'paineis'
                      ? 'font-bold text-primary dark:text-inverse-primary bg-surface-container dark:bg-[#203342]'
                      : 'font-medium text-on-surface-variant dark:text-[#9AB3C4] hover:bg-surface-container dark:hover:bg-[#203342]'
                  }`}
                >
                  Acompanhar painéis
                </button>
                <button
                  onClick={() => {
                    if (tvAutoPlay) setTvAutoPlay(false);
                    setCalendarioModoEquipeInicial(false);
                    setAba('calendario');
                  }}
                  className={`whitespace-nowrap px-2.5 py-1.5 rounded-lg text-xs xl:text-sm transition cursor-pointer ${
                    aba === 'calendario'
                      ? 'font-bold text-primary dark:text-inverse-primary bg-surface-container dark:bg-[#203342]'
                      : 'font-medium text-on-surface-variant dark:text-[#9AB3C4] hover:bg-surface-container dark:hover:bg-[#203342]'
                  }`}
                >
                  Calendário
                </button>
              </nav>
            )}
          </div>

          {/* Ações à Direita (linha única) */}
          <div className="flex flex-nowrap items-center justify-end gap-1.5 min-w-0 shrink-0">
            {!panelReadOnly && aba === 'atividades' && (
              <div className="relative hidden 2xl:block">
                <Search className="h-3.5 w-3.5 text-outline absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={busca}
                  onChange={(e) => setBusca(e.target.value)}
                  placeholder="Buscar..."
                  className="bg-surface-container dark:bg-[#203342] text-on-surface dark:text-[#F0F5F8] placeholder:text-outline pl-8 pr-2.5 py-1.5 rounded-lg text-xs border-none focus:outline-none focus:ring-2 focus:ring-primary dark:focus:ring-inverse-primary w-36"
                />
              </div>
            )}

            {!panelReadOnly && (
              <button
                onClick={() =>
                  setAba(aba === 'apontamentos' ? 'atividades' : 'apontamentos')
                }
                title="Meus apontamentos de horas no Artia"
                className={`inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 px-2.5 py-1.5 rounded-lg text-xs font-medium transition cursor-pointer ${
                  aba === 'apontamentos'
                    ? 'bg-secondary-container dark:bg-primary/25 text-on-secondary-container dark:text-inverse-primary font-bold'
                    : 'bg-surface-container dark:bg-[#203342] text-on-surface dark:text-[#F0F5F8] hover:bg-surface-container-high dark:hover:bg-[#2F475A]'
                }`}
              >
                <ClipboardList className="h-3.5 w-3.5 shrink-0 text-primary dark:text-inverse-primary" />
                <span className="hidden lg:inline">Apontamentos</span>
              </button>
            )}

            {!panelReadOnly && (
              <button
                onClick={() => {
                  setAtividadeHorasAlvo(null);
                  setModalHorasAberto(true);
                }}
                title="Apontar horas no Artia"
                className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 bg-surface-container dark:bg-[#203342] hover:bg-surface-container-high dark:hover:bg-[#2F475A] text-on-surface dark:text-[#F0F5F8] px-2.5 py-1.5 rounded-lg text-xs font-medium transition cursor-pointer"
              >
                <Clock className="h-3.5 w-3.5 shrink-0 text-primary dark:text-inverse-primary" />
                <span className="hidden lg:inline">Apontar</span>
              </button>
            )}

            {!panelReadOnly && (
              <button
                onClick={() => {
                  setAtividadeEditando(null);
                  setModalAberto(true);
                }}
                title="Nova atividade"
                className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 bg-primary hover:bg-primary-container text-on-primary px-2.5 py-1.5 rounded-lg text-xs font-display font-semibold shadow-xs transition cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5 shrink-0" />
                <span className="hidden sm:inline">Nova</span>
              </button>
            )}

            {isTechLead && !tvMode && (
              <button
                onClick={() => {
                  if (tvAutoPlay) setTvAutoPlay(false);
                  setAba(aba === 'sprints' ? 'atividades' : 'sprints');
                }}
                title="Horas por cliente / sprint"
                className={`inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 px-2.5 py-1.5 rounded-lg text-xs font-medium transition cursor-pointer ${
                  aba === 'sprints'
                    ? 'bg-secondary-container dark:bg-primary/25 text-on-secondary-container dark:text-inverse-primary font-bold'
                    : 'bg-surface-container dark:bg-[#203342] text-on-surface dark:text-[#F0F5F8] hover:bg-surface-container-high dark:hover:bg-[#2F475A]'
                }`}
              >
                <BarChart3 className="h-3.5 w-3.5 shrink-0" />
                <span className="hidden lg:inline">Sprints</span>
              </button>
            )}

            {isTechLead && tvMode && (
              <button
                type="button"
                onClick={sairModoTvTechLead}
                className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 px-2.5 py-1.5 rounded-lg text-xs font-bold bg-secondary-container dark:bg-primary/35 text-on-secondary-container dark:text-inverse-primary hover:opacity-90 transition cursor-pointer"
              >
                <Monitor className="h-3.5 w-3.5 shrink-0" />
                <span className="hidden md:inline">Sair TV</span>
              </button>
            )}

            {!panelReadOnly && <ConectividadeMenuWidget />}

            <div className="flex items-center gap-0.5 border-l border-outline-variant/50 dark:border-[#2C4457] pl-1.5 shrink-0">
              <button
                type="button"
                onClick={toggleTheme}
                title={
                  theme === 'dark'
                    ? 'Alternar para Modo Claro'
                    : 'Alternar para Modo Escuro'
                }
                className="p-1.5 rounded-lg hover:bg-surface-container dark:hover:bg-[#203342] text-on-surface-variant dark:text-[#9AB3C4] transition cursor-pointer"
              >
                {theme === 'dark' ? (
                  <Sun className="h-4 w-4 text-tertiary-fixed-dim" />
                ) : (
                  <Moon className="h-4 w-4" />
                )}
              </button>

              <button
                onClick={handleLogout}
                title="Sair"
                className="p-1.5 rounded-lg hover:bg-surface-container dark:hover:bg-[#203342] text-on-surface-variant dark:text-[#9AB3C4] hover:text-error transition cursor-pointer"
              >
                <LogOut className="h-4 w-4" />
              </button>
            </div>

            <button
              type="button"
              disabled={isTvUser}
              onClick={() => setModalFotoAberto(true)}
              title={isTvUser ? usuario.nome : `${usuario.nome} — Alterar foto de perfil`}
              className={`hidden sm:flex items-center gap-2 pl-2 border-l border-outline-variant/50 dark:border-[#2C4457] shrink-0 text-left ${
                isTvUser ? 'cursor-default' : 'cursor-pointer hover:opacity-85 transition'
              }`}
            >
              <UserAvatar
                nome={usuario.nome}
                fotoPerfilUrl={usuario.fotoPerfilUrl}
                className="h-8 w-8 text-xs"
              />
              <div className="hidden 2xl:block leading-tight min-w-0">
                <div className="text-xs font-bold text-on-surface dark:text-[#F0F5F8] whitespace-nowrap truncate max-w-[130px]">
                  {usuario.nome}
                </div>
                <div className="text-[11px] text-on-surface-variant dark:text-[#9AB3C4] whitespace-nowrap">
                  {isTvUser
                    ? 'TV / Somente leitura'
                    : isTechLead
                    ? 'Tech Lead'
                    : 'Colaborador'}
                </div>
              </div>
            </button>
          </div>
        </div>
      </header>

      <main
        className={`${containerWidthClass} ${
          tvLarge
            ? 'py-5 space-y-4 flex-1 min-h-0 flex flex-col overflow-hidden'
            : 'py-6 space-y-6 flex-1'
        }`}
      >
        {/* Faixa Limpa do Modo TV / Telão */}
        {isTvDisplay && (
          <div className="shrink-0 bg-surface-container-lowest dark:bg-[#15232F] rounded-xl border border-outline-variant/40 dark:border-[#2C4457]/60 shadow-xs overflow-hidden">
            <div className="px-6 py-4 flex flex-wrap items-center justify-between gap-4">
              <h2 className="text-lg xl:text-2xl font-bold tracking-tight text-primary dark:text-inverse-primary">
                {tvAutoPlay
                  ? effectiveTvStageIndex === 0
                    ? 'Visão Geral — Equipe'
                    : `${activeTvColab?.perfil === 'TECH_LEAD' ? 'Tech Lead' : 'Colaborador'}: ${activeTvColab?.nome ?? '—'}`
                  : 'Navegação livre'}
              </h2>

              {isTechLead && (
                <div className="flex flex-wrap items-center gap-2">
                  {tvAutoPlay && (
                    <div className="inline-flex items-center rounded-lg border border-outline-variant/50 dark:border-[#2C4457] overflow-hidden">
                      <button
                        type="button"
                        onClick={() => irParaEtapaTv(-1)}
                        title="Etapa anterior"
                        className="p-1.5 bg-surface-container-lowest dark:bg-[#1C2D3B] hover:bg-surface-container dark:hover:bg-[#203342] text-on-surface dark:text-[#F0F5F8] transition cursor-pointer"
                      >
                        <ChevronLeft className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => irParaEtapaTv(1)}
                        title="Próxima etapa"
                        className="p-1.5 bg-surface-container-lowest dark:bg-[#1C2D3B] hover:bg-surface-container dark:hover:bg-[#203342] text-on-surface dark:text-[#F0F5F8] border-l border-outline-variant/50 dark:border-[#2C4457] transition cursor-pointer"
                      >
                        <ChevronRight className="h-4 w-4" />
                      </button>
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={togglePausaTv}
                    className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                      tvAutoPlay
                        ? 'bg-surface-container hover:bg-surface-container-high dark:bg-[#203342] dark:hover:bg-[#2F475A] text-on-surface dark:text-[#F0F5F8]'
                        : 'bg-primary hover:opacity-90 text-on-primary'
                    }`}
                  >
                    {tvAutoPlay ? (
                      <>
                        <Pause className="h-3.5 w-3.5" />
                        Pausar ciclo automático
                      </>
                    ) : (
                      <>
                        <Play className="h-3.5 w-3.5" />
                        Retomar ciclo automático (TV)
                      </>
                    )}
                  </button>
                </div>
              )}
            </div>

            <div className="h-1 w-full bg-surface-container dark:bg-[#203342]">
              <div
                className={`h-full transition-all duration-1000 ease-linear ${
                  tvAutoPlay
                    ? 'bg-primary dark:bg-inverse-primary'
                    : 'bg-tertiary-container'
                }`}
                style={{ width: `${tvAutoPlay ? progressPercent : 100}%` }}
              />
            </div>
          </div>
        )}

        {feedback && (
          <div
            className={`shrink-0 flex items-center justify-between gap-3 px-4 py-3 rounded-xl border text-xs font-medium ${
              feedback.tipo === 'ok'
                ? 'bg-secondary-container/60 dark:bg-primary/25 border-primary/20 text-on-secondary-fixed dark:text-inverse-primary'
                : 'bg-error-container dark:bg-[#6E1C07]/40 border-error/30 text-on-error-container dark:text-[#FAD4C8]'
            }`}
          >
            <div className="flex items-center gap-2">
              {feedback.tipo === 'ok' ? (
                <CheckCircle2 className="h-4 w-4 shrink-0" />
              ) : (
                <AlertTriangle className="h-4 w-4 shrink-0" />
              )}
              <span>{feedback.texto}</span>
            </div>
            <button
              onClick={() => setFeedback(null)}
              className="hover:opacity-75 cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {aba === 'atividades' ? (
          <>
            {!panelReadOnly && !isTvDisplay && (
              <BarraProgressoHorasMensal
                usuario={usuario}
                realtimeVersion={realtimeVersion}
                onAbrirCalendario={(modoEquipe = false) => {
                  setCalendarioModoEquipeInicial(Boolean(modoEquipe));
                  setAba('calendario');
                }}
              />
            )}

            {/* 4 KPI Metric Cards */}
            <div className="shrink-0 grid grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="bg-white dark:bg-[#15232F] p-4 rounded-xl border border-outline-variant/40 dark:border-[#2C4457]/60 shadow-xs flex items-center justify-between">
                <div>
                  <div className="text-[11px] text-on-surface-variant dark:text-[#9AB3C4] font-semibold uppercase tracking-wider">
                    Atividades Ativas
                  </div>
                  <div
                    className={`font-bold text-primary dark:text-inverse-primary mt-1 ${
                      tvLarge ? 'text-3xl xl:text-4xl' : 'text-2xl'
                    }`}
                  >
                    {totalAtividades}
                  </div>
                </div>
                <div className="w-11 h-11 rounded-lg bg-primary-container/15 dark:bg-primary-container/30 text-primary dark:text-inverse-primary flex items-center justify-center shrink-0">
                  <ClipboardList className="h-5 w-5" />
                </div>
              </div>

              <div className="bg-white dark:bg-[#15232F] p-4 rounded-xl border border-outline-variant/40 dark:border-[#2C4457]/60 shadow-xs flex items-center justify-between">
                <div>
                  <div className="text-[11px] text-on-surface-variant dark:text-[#9AB3C4] font-semibold uppercase tracking-wider">
                    Em Atraso
                  </div>
                  <div
                    className={`font-bold mt-1 ${
                      prazosResumo.atrasadas > 0
                        ? 'text-rose-600 dark:text-rose-300'
                        : 'text-on-surface dark:text-[#F0F5F8]'
                    } ${tvLarge ? 'text-3xl xl:text-4xl' : 'text-2xl'}`}
                  >
                    {prazosResumo.atrasadas}
                  </div>
                  {prazosResumo.venceHoje > 0 && (
                    <div className="text-[11px] font-medium text-amber-700 dark:text-amber-300/90 mt-0.5">
                      +{prazosResumo.venceHoje} vence{prazosResumo.venceHoje > 1 ? 'm' : ''} hoje
                    </div>
                  )}
                </div>
                <div
                  className={`w-11 h-11 rounded-lg flex items-center justify-center shrink-0 ${
                    prazosResumo.atrasadas > 0
                      ? 'bg-rose-500/10 text-rose-600 dark:text-rose-300'
                      : 'bg-tertiary-container/20 dark:bg-tertiary/30 text-tertiary dark:text-tertiary-fixed'
                  }`}
                >
                  <AlertTriangle className="h-5 w-5" />
                </div>
              </div>

              <div className="bg-white dark:bg-[#15232F] p-4 rounded-xl border border-outline-variant/40 dark:border-[#2C4457]/60 shadow-xs flex items-center justify-between">
                <div>
                  <div className="text-[11px] text-on-surface-variant dark:text-[#9AB3C4] font-semibold uppercase tracking-wider">
                    Sync Artia + GLPI
                  </div>
                  <div
                    className={`font-bold text-on-surface dark:text-[#F0F5F8] mt-1 ${
                      tvLarge ? 'text-3xl xl:text-4xl' : 'text-2xl'
                    }`}
                  >
                    {taxaSyncArtiaGlpi}
                  </div>
                  <div className="text-[11px] text-outline dark:text-[#9AB3C4] mt-0.5">
                    {totalArtiaEGlpi} de {totalAtividades} em ambos
                  </div>
                </div>
                <div className="w-11 h-11 rounded-lg bg-secondary-container dark:bg-secondary/35 text-secondary dark:text-secondary-fixed flex items-center justify-center shrink-0">
                  <RefreshCw className="h-5 w-5" />
                </div>
              </div>

              <div className="bg-white dark:bg-[#15232F] p-4 rounded-xl border border-outline-variant/40 dark:border-[#2C4457]/60 shadow-xs flex items-center justify-between">
                <div>
                  <div className="text-[11px] text-on-surface-variant dark:text-[#9AB3C4] font-semibold uppercase tracking-wider">
                    No Prazo / Sem Prazo
                  </div>
                  <div
                    className={`font-bold text-emerald-700 dark:text-emerald-300 mt-1 ${
                      tvLarge ? 'text-3xl xl:text-4xl' : 'text-2xl'
                    }`}
                  >
                    {prazosResumo.noPrazo + prazosResumo.venceHoje} / {prazosResumo.semPrazo}
                  </div>
                  <div className="text-[11px] text-outline dark:text-[#9AB3C4] mt-0.5">
                    Status de prazo das atividades
                  </div>
                </div>
                <div className="w-11 h-11 rounded-lg bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 flex items-center justify-center shrink-0">
                  <CheckCircle2 className="h-5 w-5" />
                </div>
              </div>
            </div>

            {/* Interactive Status Filter Pill Bar (oculta durante exibição automática da TV) */}
            {!panelReadOnly && (
              <div className="shrink-0 flex flex-wrap items-center justify-between gap-4 bg-surface-container-lowest dark:bg-[#15232F] p-4 rounded-xl border border-outline-variant/40 dark:border-[#2C4457]/60 shadow-xs">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-xs font-bold text-on-surface-variant dark:text-[#9AB3C4] uppercase tracking-wider mr-1">
                    Status:
                  </span>

                  <button
                    onClick={() => setFiltroStatus('')}
                    className={`px-3 py-1.5 rounded-full text-xs transition cursor-pointer ${
                      filtroStatus === ''
                        ? 'font-bold bg-primary text-on-primary'
                        : 'font-medium bg-surface-container dark:bg-[#203342] hover:bg-surface-container-high dark:hover:bg-[#2F475A] text-on-surface dark:text-[#F0F5F8]'
                    }`}
                  >
                    Todos ({todasAtividades.length})
                  </button>

                  {STATUS_ORDER.map((statusKey) => {
                    const count = todasAtividades.filter(
                      (a) => a.status === statusKey
                    ).length;
                    const active = filtroStatus === statusKey;
                    const labelComContagem =
                      statusKey === 'CONCLUIDO'
                        ? totalConcluidasArtia !== null
                          ? `${STATUS_PILL_SHORT[statusKey]} (${totalConcluidasArtia})`
                          : STATUS_PILL_SHORT[statusKey]
                        : `${STATUS_PILL_SHORT[statusKey]} (${count})`;
                    return (
                      <button
                        key={statusKey}
                        onClick={() =>
                          setFiltroStatus(active ? '' : statusKey)
                        }
                        className={`px-3 py-1.5 rounded-full text-xs transition cursor-pointer ${
                          active
                            ? 'font-bold bg-primary text-on-primary'
                            : 'font-medium bg-surface-container dark:bg-[#203342] hover:bg-surface-container-high dark:hover:bg-[#2F475A] text-on-surface dark:text-[#F0F5F8]'
                        }`}
                      >
                        {labelComContagem}
                      </button>
                    );
                  })}
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                  <select
                    value={filtroTipo}
                    onChange={(e) => setFiltroTipo(e.target.value)}
                    className="bg-surface-container dark:bg-[#203342] text-on-surface dark:text-[#F0F5F8] text-xs font-medium rounded-lg px-3 py-2 border-none focus:outline-none focus:ring-2 focus:ring-primary/30"
                  >
                    <option value="">Todos os Tipos</option>
                    {(Object.keys(TIPO_LABELS) as TipoAtividade[]).map((k) => (
                      <option key={k} value={k}>
                        {TIPO_LABELS[k]}
                      </option>
                    ))}
                  </select>

                  {isTechLead && (
                    <>
                      {artiaEquipesDisponiveis.length > 1 && (
                        <select
                          value={artiaTeamId}
                          onChange={(e) => {
                            setArtiaTeamId(e.target.value);
                            setFiltroResponsavel('');
                          }}
                          aria-label="Selecionar equipe do Artia"
                          className="bg-surface-container dark:bg-[#203342] text-on-surface dark:text-[#F0F5F8] text-xs font-medium rounded-lg px-3 py-2 border-none focus:outline-none focus:ring-2 focus:ring-primary/30 max-w-full sm:max-w-[220px]"
                        >
                          {artiaEquipesDisponiveis.map((t) => (
                            <option key={t.id} value={t.id}>
                              Equipe: {t.nome}
                            </option>
                          ))}
                        </select>
                      )}

                      <select
                        value={filtroResponsavel}
                        onChange={(e) => setFiltroResponsavel(e.target.value)}
                        className="bg-surface-container dark:bg-[#203342] text-on-surface dark:text-[#F0F5F8] text-xs font-medium rounded-lg px-3 py-2 border-none focus:outline-none focus:ring-2 focus:ring-primary/30 max-w-full sm:max-w-[240px]"
                      >
                        <option value="">Todos os Responsáveis</option>
                        {artiaEquipe.map((m) => (
                          <option key={`artia-${m.nome}`} value={`artia-user:${m.nome}`}>
                            {m.nome} ({m.perfil === 'TECH_LEAD' ? 'Tech Lead' : 'Colaborador'})
                          </option>
                        ))}
                        {equipe.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.nome}
                          </option>
                        ))}
                      </select>

                      <select
                        value={filtroPendencia}
                        onChange={(e) => setFiltroPendencia(e.target.value)}
                        className="bg-surface-container dark:bg-[#203342] text-on-surface dark:text-[#F0F5F8] text-xs font-medium rounded-lg px-3 py-2 border-none focus:outline-none focus:ring-2 focus:ring-primary/30"
                      >
                        <option value="">Pendências: Todas</option>
                        <option value="em_validacao">
                          Em Processo de Validação ({totalEmValidacao})
                        </option>
                        <option value="sem_commit">Projetos sem Commit</option>
                        <option value="sync_artia_erro">Erro/Pendência Artia</option>
                        <option value="sync_dupla_pendente">
                          Painéis sem Sync Dupla
                        </option>
                      </select>

                      {!tvMode && (
                        <button
                          type="button"
                          onClick={ativarModoTvTechLead}
                          className="inline-flex items-center gap-1.5 bg-secondary-container dark:bg-primary/35 text-on-secondary-container dark:text-inverse-primary px-3 py-2 rounded-lg text-xs font-bold hover:opacity-90 transition cursor-pointer"
                        >
                          <Monitor className="h-3.5 w-3.5" />
                          Modo TV / Telão
                        </button>
                      )}
                    </>
                  )}

                  {(activeFiltersCount > 0 || busca) && (
                    <button
                      onClick={limparFiltros}
                      className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg text-xs text-outline hover:text-on-surface dark:hover:text-[#F0F5F8] transition cursor-pointer"
                    >
                      <X className="h-3.5 w-3.5" />
                      Limpar
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* Painel Principal de Atividades (scroll interno isolado no Modo TV) */}
            <div
              ref={tvListContainerRef}
              className={`${
                tvLarge
                  ? 'flex-1 min-h-0 overflow-y-auto pr-1 space-y-6'
                  : 'space-y-6'
              }`}
            >
              {!panelReadOnly && filtroStatus === 'CONCLUIDO' ? (
                <>
                  <AtividadesConcluidasPanel
                    usuarioAtual={usuario}
                    artiaContexto={artiaContexto}
                    buscaExterna={busca}
                    filtroResponsavelId={filtroResponsavel}
                    realtimeVersion={realtimeVersion}
                    updatingStatusId={updatingStatusId}
                    onTotalCountChange={setTotalConcluidasArtia}
                    onChangeArtiaStatus={handleChangeArtiaStatus}
                    onOpenApontamentos={(a) => {
                      setAtividadeHorasAlvo(a);
                      setModalHorasAberto(true);
                    }}
                    onOpenComentarios={(a) => setAtividadeComentarioAlvo(a)}
                  />

                  {nonEmptyStatusGroups
                    .filter((g) => g.statusKey === 'CONCLUIDO')
                    .map(({ itens }) => {
                      const locaisSemArtia = itens.filter((a) => !a.linkArtia);
                      if (locaisSemArtia.length === 0) return null;
                      return (
                        <section key="concluidas-locais" className="space-y-2.5">
                          <div className="flex items-center gap-2 px-1">
                            <span className="text-xs font-bold uppercase tracking-wider text-outline">
                              Concluídas locais (sem vínculo Artia) · {locaisSemArtia.length}
                            </span>
                          </div>
                          <div className="flex flex-col gap-2.5">
                            {locaisSemArtia.map((atividade) => (
                              <AtividadeCard
                                key={atividade.id}
                                atividade={atividade}
                                perfil={usuario.perfil}
                                readOnly={panelReadOnly}
                                tvLarge={tvLarge}
                                syncingId={syncingId}
                                updatingStatusId={updatingStatusId}
                                artiaStatuses={artiaContexto?.customStatuses}
                                artiaReadOnly={artiaContexto?.readOnly ?? false}
                                onEdit={(a) => {
                                  setAtividadeEditando(a);
                                  setModalAberto(true);
                                }}
                                onSyncArtia={handleSyncArtia}
                                onChangeLocalStatus={handleChangeLocalStatus}
                                onViewLogs={
                                  isTechLead
                                    ? (a) => {
                                        setAtividadeLogsAlvo(a);
                                        setAba('logs');
                                      }
                                    : undefined
                                }
                              />
                            ))}
                          </div>
                        </section>
                      );
                    })}
                </>
              ) : loadingLista ? (
                <div className="py-16 text-center text-sm text-outline">
                  Carregando atividades...
                </div>
              ) : nonEmptyStatusGroups.length === 0 ? (
                <div className="bg-surface-container-lowest dark:bg-[#15232F] rounded-xl border border-outline-variant/40 dark:border-[#2C4457]/60 py-14 text-center space-y-1.5">
                  <p
                    className={`font-semibold text-on-surface dark:text-[#F0F5F8] ${
                      tvLarge ? 'text-lg' : 'text-sm'
                    }`}
                  >
                    Nenhuma atividade encontrada.
                  </p>
                  {!panelReadOnly && (
                    <p className="text-xs text-outline">
                      Ajuste os filtros aplicados ou cadastre uma nova atividade.
                    </p>
                  )}
                </div>
              ) : (
                nonEmptyStatusGroups.map(({ statusKey, itens }, groupIndex) => {
                  const visual = STATUS_VISUAL[statusKey];

                  return (
                    <section key={statusKey} className="space-y-2.5">
                      <div className="flex items-center gap-2.5 px-1">
                        <span
                          className={`inline-flex items-center gap-2 rounded-full font-bold ${visual.pillBg} ${visual.pillText} ${
                            tvLarge
                              ? 'px-3.5 py-1 text-sm xl:text-base'
                              : 'px-2.5 py-1 text-xs'
                          }`}
                        >
                          <span
                            className={`rounded-full ${visual.dotColor} ${
                              tvLarge ? 'h-2 w-2' : 'h-1.5 w-1.5'
                            }`}
                          />
                          {STATUS_LABELS[statusKey]}
                        </span>
                        <span
                          className={`text-outline font-medium ${
                            tvLarge ? 'text-sm xl:text-base' : 'text-xs'
                          }`}
                        >
                          {itens.length}{' '}
                          {itens.length === 1 ? 'atividade' : 'atividades'}
                        </span>
                      </div>

                      <div className="flex flex-col gap-2.5">
                        {itens.map((atividade) => (
                          <AtividadeCard
                            key={atividade.id}
                            atividade={atividade}
                            perfil={usuario.perfil}
                            readOnly={panelReadOnly || atividade.id.startsWith('artia:')}
                            tvLarge={tvLarge}
                            syncingId={syncingId}
                            updatingStatusId={updatingStatusId}
                            artiaStatuses={artiaContexto?.customStatuses}
                            artiaReadOnly={artiaContexto?.readOnly ?? false}
                            onEdit={(a) => {
                              setAtividadeEditando(a);
                              setModalAberto(true);
                            }}
                            onSyncArtia={handleSyncArtia}
                            onChangeArtiaStatus={
                              !panelReadOnly ? handleChangeArtiaStatus : undefined
                            }
                            onChangeLocalStatus={
                              !panelReadOnly ? handleChangeLocalStatus : undefined
                            }
                            onComment={
                              !panelReadOnly
                                ? (a) => setAtividadeComentarioAlvo(a)
                                : undefined
                            }
                            onLogHours={
                              !panelReadOnly
                                ? (a) => {
                                    setAtividadeHorasAlvo(a);
                                    setModalHorasAberto(true);
                                  }
                                : undefined
                            }
                            onViewLogs={
                              isTechLead && !panelReadOnly
                                ? (a) => {
                                    setAtividadeLogsAlvo(a);
                                    setAba('logs');
                                  }
                                : undefined
                            }
                          />
                        ))}
                      </div>
                    </section>
                  );
                })
              )}
            </div>
          </>
        ) : aba === 'paineis' ? (
          <PaineisPanel
            usuarioAtual={usuario}
            atividadesDisponiveis={todasAtividades}
            readOnly={panelReadOnly}
          />
        ) : aba === 'calendario' ? (
          !panelReadOnly && (
            <CalendarioApontamentosPanel
              usuarioAtual={usuario}
              realtimeVersion={realtimeVersion}
              modoEquipeInicial={calendarioModoEquipeInicial}
              onApontarNaData={(dataIso) => {
                setAtividadeHorasAlvo(null);
                setDataApontamentoInicial(dataIso);
                setModalHorasAberto(true);
              }}
              onMutated={() => {
                setRealtimeVersion((v) => v + 1);
              }}
            />
          )
        ) : aba === 'apontamentos' ? (
          !panelReadOnly && (
            <MeusApontamentosPanel
              usuarioAtual={usuario}
              equipe={equipe}
              artiaContexto={artiaContexto}
              realtimeVersion={realtimeVersion}
              onOpenNovoApontamento={() => {
                setAtividadeHorasAlvo(null);
                setModalHorasAberto(true);
              }}
              onMutated={() => {
                carregarAtividades(true);
                carregarArtia(true);
              }}
            />
          )
        ) : aba === 'sprints' ? (
          isTechLead && <SprintHorasPanel />
        ) : (
          isTechLead && (
            <AuditLogsPanel
              equipe={equipe}
              atividadeSelecionada={atividadeLogsAlvo}
              onClearAtividade={() => setAtividadeLogsAlvo(null)}
            />
          )
        )}
      </main>

      {modalAberto && !panelReadOnly && (
        <AtividadeFormModal
          atividade={atividadeEditando}
          usuarioAtual={usuario}
          equipe={equipe}
          artiaReadOnly={artiaContexto?.readOnly ?? true}
          artiaCustomStatuses={artiaContexto?.customStatuses}
          glpiWebUrl={artiaContexto?.glpiWebUrl ?? null}
          onClose={() => {
            setModalAberto(false);
            setAtividadeEditando(null);
          }}
          onSaved={handleSaved}
        />
      )}

      {modalFotoAberto && !isTvUser && (
        <ProfilePhotoModal
          usuario={usuario}
          onClose={() => setModalFotoAberto(false)}
          onUpdated={(atualizado) => {
            setUsuario(atualizado);
            setModalFotoAberto(false);
            carregarAtividades(true);
            setFeedback({
              tipo: 'ok',
              texto: atualizado.fotoPerfilUrl
                ? 'Foto de perfil atualizada com sucesso.'
                : 'Foto de perfil removida. Exibindo avatar com iniciais.',
            });
          }}
        />
      )}

      {modalHorasAberto && !panelReadOnly && (
        <ApontamentoHorasModal
          atividadesComArtia={atividadesComArtiaModal}
          atividadeInicial={atividadeHorasAlvo}
          dataInicial={dataApontamentoInicial}
          artiaContexto={artiaContexto}
          onUpdated={() => {
            carregarAtividades(true);
            carregarArtia(true);
            setRealtimeVersion((v) => v + 1);
          }}
          onClose={() => {
            setModalHorasAberto(false);
            setAtividadeHorasAlvo(null);
            setDataApontamentoInicial(null);
          }}
        />
      )}

      {atividadeComentarioAlvo && !panelReadOnly && (
        <ComentariosAtividadeModal
          atividade={atividadeComentarioAlvo}
          artiaContexto={artiaContexto}
          onCommented={() => {
            carregarAtividades(true);
            setRealtimeVersion((v) => v + 1);
          }}
          onClose={() => setAtividadeComentarioAlvo(null)}
        />
      )}

      {modalImportArtiaAberto && !panelReadOnly && (
        <ImportArtiaModal
          usuarioAtual={usuario}
          equipe={equipe}
          onClose={() => setModalImportArtiaAberto(false)}
          onImported={(titulo) => {
            carregarAtividades(true);
            setFeedback({
              tipo: 'ok',
              texto: `Atividade "${titulo}" importada do Artia com sucesso.`,
            });
          }}
        />
      )}
    </div>
  );
}

export default App;
