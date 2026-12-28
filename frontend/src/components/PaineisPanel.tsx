import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Edit3,
  ExternalLink,
  GitCommit,
  LayoutGrid,
  Link2,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  Server,
  ShieldCheck,
  X,
} from 'lucide-react';
import { api, ApiError } from '../api';
import {
  Ambiente,
  AMBIENTE_LABELS,
  Atividade,
  formatDateTime,
  Painel,
  PainelPendencia,
  Usuario,
} from '../types';

interface PaineisPanelProps {
  usuarioAtual: Usuario;
  atividadesDisponiveis: Atividade[];
  readOnly?: boolean;
}

interface ActivityPickerProps {
  atividades: Atividade[];
  value: string;
  onChange: (val: string) => void;
}

function ActivitySearchPicker({
  atividades,
  value,
  onChange,
}: ActivityPickerProps) {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [buscandoArtia, setBuscandoArtia] = useState(false);
  const [resultadosArtia, setResultadosArtia] = useState<
    Array<{ artiaActivityId: string; titulo: string; statusArtia: string; linkArtia: string }>
  >([]);

  useEffect(() => {
    const q = query.trim();
    if (!open || q.length < 3 || q.startsWith('http')) {
      setResultadosArtia([]);
      setBuscandoArtia(false);
      return;
    }
    let cancelled = false;
    setBuscandoArtia(true);
    const timer = window.setTimeout(() => {
      api
        .buscarAtividadesArtia(q)
        .then((res) => {
          if (!cancelled) setResultadosArtia(res.atividades);
        })
        .catch(() => {
          if (!cancelled) setResultadosArtia([]);
        })
        .finally(() => {
          if (!cancelled) setBuscandoArtia(false);
        });
    }, 350);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [query, open]);

  const selectedLabel = useMemo(() => {
    if (!value) return '';
    if (value.startsWith('ref:')) return value.slice(4);
    if (value.startsWith('db:')) {
      const id = value.slice(3);
      const found = atividades.find((a) => a.id === id);
      return found ? found.titulo : '';
    }
    return '';
  }, [value, atividades]);

  const opcoes = useMemo(() => {
    const q = query.trim().toLowerCase();
    const vistos = new Set<string>();
    const lista: Array<{ key: string; val: string; titulo: string; badge?: string }> = [];

    const locais = q
      ? atividades.filter(
          (a) =>
            a.titulo.toLowerCase().includes(q) ||
            a.id.toLowerCase().includes(q) ||
            (a.descricao ?? '').toLowerCase().includes(q)
        )
      : atividades;

    for (const a of locais.slice(0, 10)) {
      const isArtia = a.id.startsWith('artia:');
      const artiaId = isArtia ? a.id.replace(/^artia:/, '') : null;
      if (artiaId) vistos.add(artiaId);
      lista.push({
        key: a.id,
        val: isArtia
          ? `ref:#${artiaId} - ${a.titulo.slice(0, 160)}`
          : `db:${a.id}`,
        titulo: a.titulo,
        badge: isArtia ? 'Artia' : undefined,
      });
    }

    for (const r of resultadosArtia) {
      if (vistos.has(r.artiaActivityId)) continue;
      vistos.add(r.artiaActivityId);
      lista.push({
        key: `artia-search-${r.artiaActivityId}`,
        val: `ref:#${r.artiaActivityId} - ${r.titulo.slice(0, 160)}`,
        titulo: r.titulo,
        badge: `Artia • ${r.statusArtia}`,
      });
    }

    return lista;
  }, [atividades, resultadosArtia, query]);

  return (
    <div className="relative space-y-1">
      <span className="font-semibold text-on-surface dark:text-[#F0F5F8] block">
        Vincular Atividade (opcional — digite título, nº GLPI ou cole link do Artia)
      </span>

      {value && !open ? (
        <div className="flex items-center justify-between gap-2 bg-secondary-container/60 dark:bg-primary/25 text-on-secondary-container dark:text-inverse-primary rounded-lg px-3 py-2 text-xs">
          <span className="truncate font-medium">{selectedLabel}</span>
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => {
                setQuery('');
                setOpen(true);
              }}
              className="underline text-[11px] cursor-pointer"
            >
              Trocar
            </button>
            <button
              type="button"
              onClick={() => {
                onChange('');
                setQuery('');
              }}
              title="Remover vínculo"
              className="p-0.5 hover:opacity-75 cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      ) : (
        <div className="relative">
          <Search className="h-3.5 w-3.5 text-outline absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={query}
            onFocus={() => setOpen(true)}
            onChange={(e) => {
              setQuery(e.target.value);
              setOpen(true);
            }}
            placeholder="Ex.: 8992, visita puerperal ou cole https://app2.artia.com/..."
            className="w-full bg-surface-container dark:bg-[#203342] text-on-surface dark:text-[#F0F5F8] placeholder:text-outline pl-8 pr-8 py-2 rounded-lg text-xs border-none focus:outline-none focus:ring-2 focus:ring-primary/40"
          />
          {(query || open) && (
            <button
              type="button"
              onClick={() => {
                setQuery('');
                setOpen(false);
              }}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-outline hover:text-on-surface cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      )}

      {open && (
        <div className="absolute z-20 left-0 right-0 mt-1 max-h-56 overflow-y-auto rounded-xl border border-outline-variant/60 dark:border-[#2C4457] bg-surface-container-lowest dark:bg-[#15232F] shadow-lg divide-y divide-outline-variant/25 dark:divide-[#2C4457]/40">
          {buscandoArtia && (
            <div className="px-3 py-2 text-xs text-outline flex items-center gap-2">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              Buscando também em atividades concluídas no Artia...
            </div>
          )}

          {opcoes.map((opt) => (
            <button
              key={opt.key}
              type="button"
              onClick={() => {
                onChange(opt.val);
                setQuery('');
                setOpen(false);
              }}
              className="w-full text-left px-3 py-2 text-xs hover:bg-surface-container dark:hover:bg-[#203342] transition cursor-pointer flex items-center gap-2"
            >
              {opt.badge && (
                <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-secondary-container/70 dark:bg-primary/25 text-on-secondary-container dark:text-inverse-primary shrink-0">
                  {opt.badge}
                </span>
              )}
              <span className="truncate text-on-surface dark:text-[#F0F5F8]">
                {opt.titulo}
              </span>
            </button>
          ))}

          {query.trim().length >= 3 && (
            <button
              type="button"
              onClick={() => {
                onChange(`ref:${query.trim().slice(0, 290)}`);
                setQuery('');
                setOpen(false);
              }}
              className="w-full text-left px-3 py-2 text-xs bg-surface-container-low/70 dark:bg-[#1C2D3B] hover:bg-surface-container dark:hover:bg-[#203342] text-primary dark:text-inverse-primary font-semibold cursor-pointer"
            >
              Usar referência digitada: "{query.trim().slice(0, 80)}"
            </button>
          )}

          {!buscandoArtia && opcoes.length === 0 && query.trim().length < 3 && (
            <div className="px-3 py-2.5 text-xs text-outline">
              Digite pelo menos 3 caracteres para pesquisar no Artia.
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function resolverLinkAtividade(
  atividadeRef: string | null | undefined,
  artiaBaseUrl: string | null
): string | null {
  const val = (atividadeRef ?? '').trim();
  if (!val) return null;
  if (val.startsWith('https://')) return val;
  const hashMatch = val.match(/^#(\d{5,12})\b/);
  if (hashMatch && artiaBaseUrl) {
    return `${artiaBaseUrl}/activities/${hashMatch[1]}`;
  }
  return null;
}

export function PaineisPanel({
  usuarioAtual,
  atividadesDisponiveis,
  readOnly = false,
}: PaineisPanelProps) {
  const isReadOnly = readOnly || usuarioAtual.perfil === 'TV';

  const [paineis, setPaineis] = useState<Painel[]>([]);
  const [artiaBaseUrl, setArtiaBaseUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  const [busca, setBusca] = useState('');
  const [filtroEstado, setFiltroEstado] = useState<'' | Ambiente>('');
  const [filtroCategoria, setFiltroCategoria] = useState('');
  const [resolvendoId, setResolvendoId] = useState<string | null>(null);

  // Modal: modo "chamado" (novo), "editar-chamado" (editar existente) ou "estado"
  const [editando, setEditando] = useState<Painel | null>(null);
  const [editandoPendencia, setEditandoPendencia] = useState<PainelPendencia | null>(null);
  const [modoModal, setModoModal] = useState<'chamado' | 'editar-chamado' | 'estado'>('chamado');
  const [formEstado, setFormEstado] = useState<Ambiente>('VALIDACAO');
  const [formChamado, setFormChamado] = useState('');
  const [formCommit, setFormCommit] = useState('');
  const [formLinkValidacao, setFormLinkValidacao] = useState('');
  const [formAtividadeVinculo, setFormAtividadeVinculo] = useState('');
  const [formObservacao, setFormObservacao] = useState('');
  const [salvando, setSalvando] = useState(false);
  const [erroForm, setErroForm] = useState<string | null>(null);

  const carregar = useCallback(async () => {
    setLoading(true);
    setErro(null);
    try {
      const res = await api.listarPaineis();
      setPaineis(res.paineis);
      setArtiaBaseUrl(res.artiaBaseUrl ?? null);
    } catch (err) {
      setErro(
        err instanceof ApiError
          ? err.message
          : 'Não foi possível carregar os painéis.'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    carregar();
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        carregar();
      }
    }, 60_000);
    return () => window.clearInterval(timer);
  }, [carregar]);

  function abrirModalNovoChamado(p: Painel) {
    setEditando(p);
    setEditandoPendencia(null);
    setModoModal('chamado');
    setFormEstado('VALIDACAO');
    setFormChamado('');
    setFormCommit('');
    setFormLinkValidacao('');
    setFormAtividadeVinculo('');
    setFormObservacao('');
    setErroForm(null);
  }

  function abrirModalEditarChamado(p: Painel, pd: PainelPendencia) {
    setEditando(p);
    setEditandoPendencia(pd);
    setModoModal('editar-chamado');
    setFormEstado(p.estado);
    setFormChamado(pd.chamadoMudanca);
    setFormCommit(pd.linkCommit ?? '');
    setFormLinkValidacao(pd.linkValidacao ?? '');
    if (pd.atividadeId) {
      setFormAtividadeVinculo(`db:${pd.atividadeId}`);
    } else if (pd.atividadeRef) {
      setFormAtividadeVinculo(`ref:${pd.atividadeRef}`);
    } else {
      setFormAtividadeVinculo('');
    }
    setFormObservacao(pd.observacao ?? '');
    setErroForm(null);
  }

  function abrirModalEstado(p: Painel) {
    setEditando(p);
    setEditandoPendencia(null);
    setModoModal('estado');
    setFormEstado(p.estado);
    setFormChamado(p.chamadoMudanca ?? '');
    setFormCommit(p.linkCommit ?? '');
    setFormLinkValidacao(p.linkValidacao ?? '');
    if (p.atividadeId) {
      setFormAtividadeVinculo(`db:${p.atividadeId}`);
    } else if (p.atividadeRef) {
      setFormAtividadeVinculo(`ref:${p.atividadeRef}`);
    } else {
      setFormAtividadeVinculo('');
    }
    setFormObservacao(p.observacao ?? '');
    setErroForm(null);
  }

  async function handleSalvar(e: React.FormEvent) {
    e.preventDefault();
    if (!editando) return;
    setSalvando(true);
    setErroForm(null);

    let atividadeId: string | null = null;
    let atividadeRef: string | null = null;
    if (formAtividadeVinculo.startsWith('db:')) {
      atividadeId = formAtividadeVinculo.slice(3);
    } else if (formAtividadeVinculo.startsWith('ref:')) {
      atividadeRef = formAtividadeVinculo.slice(4);
    }

    try {
      const res =
        modoModal === 'chamado'
          ? await api.adicionarPendenciaPainel(editando.id, {
              chamadoMudanca: formChamado.trim(),
              linkCommit: formCommit.trim() || null,
              linkValidacao: formLinkValidacao.trim() || null,
              atividadeId,
              atividadeRef,
              observacao: formObservacao.trim() || null,
            })
          : modoModal === 'editar-chamado' && editandoPendencia
            ? await api.atualizarPendenciaPainel(editando.id, editandoPendencia.id, {
                chamadoMudanca: formChamado.trim(),
                linkCommit: formCommit.trim() || null,
                linkValidacao: formLinkValidacao.trim() || null,
                atividadeId,
                atividadeRef,
                observacao: formObservacao.trim() || null,
              })
            : await api.atualizarPainel(editando.id, {
                estado: formEstado,
                observacao: formObservacao.trim() || null,
              });

      setPaineis((prev) =>
        prev.map((item) => (item.id === res.painel.id ? res.painel : item))
      );
      setEditando(null);
      setEditandoPendencia(null);
    } catch (err) {
      setErroForm(
        err instanceof ApiError ? err.message : 'Erro ao atualizar painel.'
      );
    } finally {
      setSalvando(false);
    }
  }

  async function handleTogglePendencia(
    painelId: string,
    pendenciaId: string,
    pendente: boolean
  ) {
    setResolvendoId(pendenciaId);
    setErro(null);
    try {
      const res = await api.atualizarPendenciaPainel(
        painelId,
        pendenciaId,
        { pendente }
      );
      setPaineis((prev) =>
        prev.map((item) => (item.id === res.painel.id ? res.painel : item))
      );
    } catch (err) {
      setErro(
        err instanceof ApiError
          ? err.message
          : 'Erro ao atualizar status do chamado.'
      );
    } finally {
      setResolvendoId(null);
    }
  }

  const categorias = useMemo(
    () =>
      Array.from(new Set(paineis.map((p) => p.categoria))).sort((a, b) =>
        a.localeCompare(b, 'pt-BR')
      ),
    [paineis]
  );

  const filtrados = useMemo(() => {
    const q = busca.trim().toLowerCase();
    return paineis.filter((p) => {
      if (filtroEstado && p.estado !== filtroEstado) return false;
      if (filtroCategoria && p.categoria !== filtroCategoria) return false;
      if (q) {
        const matchBase =
          p.nome.toLowerCase().includes(q) ||
          p.categoria.toLowerCase().includes(q) ||
          (p.chamadoMudanca ?? '').toLowerCase().includes(q);
        const matchPend = (p.pendencias ?? []).some(
          (pd) =>
            pd.chamadoMudanca.toLowerCase().includes(q) ||
            (pd.atividadeRef ?? '').toLowerCase().includes(q)
        );
        if (!matchBase && !matchPend) return false;
      }
      return true;
    });
  }, [paineis, busca, filtroEstado, filtroCategoria]);

  const agrupados = useMemo(() => {
    const map = new Map<string, Painel[]>();
    for (const p of filtrados) {
      const list = map.get(p.categoria) ?? [];
      list.push(p);
      map.set(p.categoria, list);
    }
    return Array.from(map.entries());
  }, [filtrados]);

  const totalValidacao = paineis.filter((p) => p.estado === 'VALIDACAO').length;
  const totalProducao = paineis.filter((p) => p.estado === 'PRODUCAO').length;
  const totalChamadosPendentes = paineis.reduce(
    (acc, p) => acc + (p.pendencias ?? []).filter((pd) => pd.pendente).length,
    0
  );

  return (
    <section className="space-y-6">
      {/* Cabeçalho — Padrão T+Fluxo */}
      <div className="bg-surface-container-lowest dark:bg-[#15232F] border border-outline-variant/40 dark:border-[#2C4457]/60 rounded-xl p-5 shadow-xs flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="h-10 w-10 rounded-lg bg-primary text-on-primary flex items-center justify-center shrink-0">
            <LayoutGrid className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-base font-bold tracking-tight text-on-surface dark:text-[#F0F5F8]">
              Acompanhar Painéis — São Lourenço
            </h2>
            <p className="text-xs text-on-surface-variant dark:text-[#9AB3C4] mt-0.5">
              Controle de Validação/Produção, múltiplos chamados com link de validação e commit, com histórico no Neon.
            </p>
          </div>
        </div>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white dark:bg-[#15232F] border border-outline-variant/40 dark:border-[#2C4457]/60 rounded-xl p-4 shadow-xs flex items-center justify-between">
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-wider text-on-surface-variant dark:text-[#9AB3C4]">
              Total de Painéis
            </div>
            <div className="text-2xl font-bold text-on-surface dark:text-[#F0F5F8] mt-1 tabular-nums">
              {paineis.length}
            </div>
          </div>
          <div className="h-11 w-11 rounded-lg bg-primary-container/15 dark:bg-primary-container/30 text-primary dark:text-inverse-primary flex items-center justify-center shrink-0">
            <LayoutGrid className="h-5 w-5" />
          </div>
        </div>

        <button
          type="button"
          onClick={() =>
            setFiltroEstado(filtroEstado === 'VALIDACAO' ? '' : 'VALIDACAO')
          }
          className={`text-left bg-white dark:bg-[#15232F] border rounded-xl p-4 shadow-xs flex items-center justify-between transition cursor-pointer ${
            filtroEstado === 'VALIDACAO'
              ? 'border-primary dark:border-inverse-primary ring-2 ring-primary/20'
              : 'border-outline-variant/30 dark:border-[#2C4457]/60 hover:border-outline-variant'
          }`}
        >
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-wider text-on-surface-variant dark:text-[#9AB3C4]">
              Em Validação ({totalChamadosPendentes} chamado{totalChamadosPendentes === 1 ? '' : 's'})
            </div>
            <div className="text-2xl font-bold text-tertiary dark:text-tertiary-fixed mt-1 tabular-nums">
              {totalValidacao}
            </div>
          </div>
          <div className="h-11 w-11 rounded-lg bg-tertiary-container/25 dark:bg-tertiary/35 text-tertiary dark:text-tertiary-fixed flex items-center justify-center shrink-0">
            <AlertTriangle className="h-5 w-5" />
          </div>
        </button>

        <button
          type="button"
          onClick={() =>
            setFiltroEstado(filtroEstado === 'PRODUCAO' ? '' : 'PRODUCAO')
          }
          className={`text-left bg-white dark:bg-[#15232F] border rounded-xl p-4 shadow-xs flex items-center justify-between transition cursor-pointer ${
            filtroEstado === 'PRODUCAO'
              ? 'border-primary dark:border-inverse-primary ring-2 ring-primary/20'
              : 'border-outline-variant/30 dark:border-[#2C4457]/60 hover:border-outline-variant'
          }`}
        >
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-wider text-on-surface-variant dark:text-[#9AB3C4]">
              Em Produção
            </div>
            <div className="text-2xl font-bold text-emerald-700 dark:text-emerald-300 mt-1 tabular-nums">
              {totalProducao}
            </div>
          </div>
          <div className="h-11 w-11 rounded-lg bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 flex items-center justify-center shrink-0">
            <Server className="h-5 w-5" />
          </div>
        </button>
      </div>

      {/* Filtros */}
      <div className="flex flex-wrap items-center gap-2.5">
        <div className="relative flex-1 min-w-[200px] max-w-sm">
          <Search className="h-4 w-4 text-outline absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            placeholder="Buscar painel ou chamado..."
            className="w-full bg-surface-container dark:bg-[#203342] text-on-surface dark:text-[#F0F5F8] placeholder:text-outline pl-9 pr-3 py-2 rounded-lg text-xs border-none focus:outline-none focus:ring-2 focus:ring-primary/30"
          />
        </div>

        <select
          value={filtroCategoria}
          onChange={(e) => setFiltroCategoria(e.target.value)}
          className="bg-surface-container dark:bg-[#203342] text-on-surface dark:text-[#F0F5F8] text-xs font-medium rounded-lg px-3 py-2 border-none focus:outline-none focus:ring-2 focus:ring-primary/30"
        >
          <option value="">Todas as Categorias</option>
          {categorias.map((cat) => (
            <option key={cat} value={cat}>
              {cat}
            </option>
          ))}
        </select>

        <select
          value={filtroEstado}
          onChange={(e) => setFiltroEstado(e.target.value as '' | Ambiente)}
          className="bg-surface-container dark:bg-[#203342] text-on-surface dark:text-[#F0F5F8] text-xs font-medium rounded-lg px-3 py-2 border-none focus:outline-none focus:ring-2 focus:ring-primary/30"
        >
          <option value="">Todos os Estados</option>
          <option value="VALIDACAO">Validação</option>
          <option value="PRODUCAO">Produção</option>
        </select>

        {(busca || filtroCategoria || filtroEstado) && (
          <button
            type="button"
            onClick={() => {
              setBusca('');
              setFiltroCategoria('');
              setFiltroEstado('');
            }}
            className="inline-flex items-center gap-1 px-2.5 py-2 rounded-lg text-xs text-outline hover:text-on-surface dark:hover:text-[#F0F5F8] cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
            Limpar
          </button>
        )}
      </div>

      {erro && (
        <div className="flex items-start gap-2 rounded-xl bg-error-container dark:bg-[#6E1C07]/35 border border-error/30 text-on-error-container dark:text-[#FAD4C8] px-4 py-3 text-xs font-medium">
          <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
          <span>{erro}</span>
        </div>
      )}

      {/* Lista por Categoria */}
      {loading ? (
        <div className="py-16 flex flex-col items-center justify-center gap-2 text-sm text-outline">
          <Loader2 className="h-6 w-6 animate-spin text-primary dark:text-inverse-primary" />
          <span>Carregando painéis...</span>
        </div>
      ) : agrupados.length === 0 ? (
        <div className="bg-surface-container-lowest dark:bg-[#15232F] rounded-xl border border-outline-variant/40 dark:border-[#2C4457]/60 py-14 text-center text-sm text-outline">
          Nenhum painel encontrado com os filtros atuais.
        </div>
      ) : (
        <div className="space-y-6">
          {agrupados.map(([categoria, itens]) => (
            <div key={categoria} className="space-y-2.5">
              <div className="flex items-center gap-2.5 px-1">
                <h3 className="text-sm font-bold text-on-surface dark:text-[#F0F5F8]">
                  {categoria}
                </h3>
                <span className="text-xs text-outline">
                  {itens.length} {itens.length === 1 ? 'painel' : 'painéis'}
                </span>
              </div>

              <div className="space-y-2">
                {itens.map((p) => {
                  const emValidacao = p.estado === 'VALIDACAO';
                  const pendentes = (p.pendencias ?? []).filter((pd) => pd.pendente);

                  return (
                    <div
                      key={p.id}
                      className={`rounded-xl bg-surface-container-lowest dark:bg-[#15232F] border transition-all overflow-hidden ${
                        pendentes.length > 1
                          ? 'border-error/60 dark:border-error/60'
                          : emValidacao
                            ? 'border-tertiary/50 dark:border-tertiary-fixed/40'
                            : 'border-outline-variant/40 dark:border-[#2C4457]/60'
                      }`}
                    >
                      <div className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-sm font-semibold text-on-surface dark:text-[#F0F5F8]">
                              {p.nome}
                            </span>
                            <span
                              className={`inline-flex items-center gap-1 text-[11px] font-bold px-2.5 py-0.5 rounded-full ${
                                emValidacao
                                  ? 'bg-tertiary-fixed text-on-tertiary-fixed dark:bg-tertiary/35 dark:text-tertiary-fixed'
                                  : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                              }`}
                            >
                              {emValidacao ? (
                                <AlertTriangle className="h-3 w-3" />
                              ) : (
                                <CheckCircle2 className="h-3 w-3" />
                              )}
                              {AMBIENTE_LABELS[p.estado]}
                            </span>

                            {pendentes.length > 0 && (
                              <span
                                className={`inline-flex items-center gap-1 text-[11px] font-bold px-2.5 py-0.5 rounded-full ${
                                  pendentes.length >= 2
                                    ? 'bg-error-container text-on-error-container dark:bg-[#6E1C07]/50 dark:text-[#FAD4C8]'
                                    : 'bg-secondary-container text-on-secondary-container dark:bg-primary/30 dark:text-inverse-primary'
                                }`}
                              >
                                {pendentes.length}{' '}
                                {pendentes.length === 1
                                  ? 'chamado pendente'
                                  : 'chamados pendentes'}
                              </span>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-outline">
                            {pendentes.length === 0 && p.linkValidacao && (
                              <a
                                href={p.linkValidacao}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-primary dark:text-inverse-primary hover:underline font-medium"
                              >
                                <ShieldCheck className="h-3.5 w-3.5" />
                                Link de validação
                                <ExternalLink className="h-3 w-3" />
                              </a>
                            )}
                            {p.ultimaAtualizacaoPor && (
                              <span>
                                Atualizado por {p.ultimaAtualizacaoPor.nome} em{' '}
                                {formatDateTime(p.ultimaAtualizacaoEm)}
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          {!isReadOnly && (
                            <>
                              <button
                                type="button"
                                onClick={() => abrirModalNovoChamado(p)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-primary hover:opacity-90 dark:bg-primary-container dark:hover:bg-primary text-on-primary transition cursor-pointer"
                              >
                                <Plus className="h-3.5 w-3.5" />
                                Chamado
                              </button>
                              <button
                                type="button"
                                onClick={() => abrirModalEstado(p)}
                                title="Alterar estado do painel"
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-surface-container dark:bg-[#203342] hover:bg-surface-container-high dark:hover:bg-[#2F475A] text-on-surface dark:text-[#F0F5F8] transition cursor-pointer"
                              >
                                <Edit3 className="h-3.5 w-3.5" />
                                Estado
                              </button>
                            </>
                          )}
                        </div>
                      </div>

                      {/* Lista de chamados pendentes do painel (suporta 1, 2 ou mais) */}
                      {pendentes.length > 0 && (
                        <div className="border-t border-outline-variant/30 dark:border-[#2C4457]/60 px-5 py-2.5 bg-surface-container-low/50 dark:bg-[#13202B] divide-y divide-outline-variant/25 dark:divide-[#2C4457]/40">
                          {pendentes.map((pd) => {
                            const atvLabel =
                              pd.atividade?.titulo ?? pd.atividadeRef ?? null;
                            const atvUrl = resolverLinkAtividade(
                              pd.atividadeRef,
                              artiaBaseUrl
                            );
                            return (
                              <div
                                key={pd.id}
                                className="py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs"
                              >
                                <div className="min-w-0 flex-1 space-y-1.5">
                                  {(atvLabel || pd.observacao) && (
                                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-on-surface dark:text-[#F0F5F8]">
                                      {atvLabel && (
                                        <span className="font-semibold break-words">
                                          {atvLabel}
                                        </span>
                                      )}
                                      {pd.observacao && (
                                        <span className="text-outline">
                                          • {pd.observacao}
                                        </span>
                                      )}
                                    </div>
                                  )}

                                  {/* Seção de Links da atividade/chamado */}
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <span className="text-[10px] font-bold uppercase tracking-wider text-outline mr-1">
                                      Links:
                                    </span>
                                    {pd.chamadoMudanca.startsWith('https://') ? (
                                      <a
                                        href={pd.chamadoMudanca}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-secondary-container/70 dark:bg-primary/25 text-on-secondary-container dark:text-inverse-primary hover:opacity-85 font-semibold"
                                      >
                                        <Link2 className="h-3 w-3" />
                                        Chamado
                                        <ExternalLink className="h-3 w-3 opacity-70" />
                                      </a>
                                    ) : (
                                      <span className="px-2 py-0.5 rounded-md bg-surface-container dark:bg-[#203342] font-semibold text-on-surface dark:text-[#F0F5F8]">
                                        Chamado {pd.chamadoMudanca}
                                      </span>
                                    )}

                                    {pd.linkValidacao && (
                                      <a
                                        href={pd.linkValidacao}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/25 font-semibold"
                                      >
                                        <ShieldCheck className="h-3 w-3" />
                                        Validação
                                        <ExternalLink className="h-3 w-3 opacity-70" />
                                      </a>
                                    )}

                                    {pd.linkCommit && (
                                      <a
                                        href={pd.linkCommit}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-surface-container dark:bg-[#203342] text-primary dark:text-inverse-primary hover:bg-surface-container-high dark:hover:bg-[#2F475A] font-semibold"
                                      >
                                        <GitCommit className="h-3 w-3" />
                                        Commit
                                        <ExternalLink className="h-3 w-3 opacity-70" />
                                      </a>
                                    )}

                                    {atvUrl && (
                                      <a
                                        href={atvUrl}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-surface-container dark:bg-[#203342] text-primary dark:text-inverse-primary hover:bg-surface-container-high dark:hover:bg-[#2F475A] font-semibold"
                                      >
                                        Artia
                                        <ExternalLink className="h-3 w-3 opacity-70" />
                                      </a>
                                    )}
                                  </div>
                                </div>

                                {!isReadOnly && (
                                  <div className="flex items-center gap-1.5 shrink-0">
                                    <button
                                      type="button"
                                      onClick={() => abrirModalEditarChamado(p, pd)}
                                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-medium bg-surface-container dark:bg-[#203342] hover:bg-surface-container-high dark:hover:bg-[#2F475A] text-on-surface dark:text-[#F0F5F8] transition cursor-pointer"
                                    >
                                      <Edit3 className="h-3 w-3" />
                                      Editar
                                    </button>
                                    <button
                                      type="button"
                                      disabled={resolvendoId === pd.id}
                                      onClick={() =>
                                        handleTogglePendencia(p.id, pd.id, false)
                                      }
                                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-700 dark:text-emerald-300 transition cursor-pointer disabled:opacity-50"
                                    >
                                      <CheckCircle2 className="h-3.5 w-3.5" />
                                      {resolvendoId === pd.id
                                        ? 'Concluindo...'
                                        : 'Concluir'}
                                    </button>
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Modal: Novo Chamado Pendente ou Alterar Estado */}
      {editando && !isReadOnly && (
        <div className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-surface-container-lowest dark:bg-[#15232F] border border-outline-variant/50 dark:border-[#2C4457] rounded-2xl shadow-2xl w-full max-w-lg overflow-visible">
            <div className="px-6 py-4 border-b border-outline-variant/40 dark:border-[#2C4457] flex items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-on-surface dark:text-[#F0F5F8]">
                  {modoModal === 'chamado'
                    ? `Anexar Chamado — ${editando.nome}`
                    : modoModal === 'editar-chamado'
                      ? `Editar Chamado — ${editando.nome}`
                      : `Alterar Estado — ${editando.nome}`}
                </h3>
                <p className="text-xs text-outline">
                  {editando.projeto} • {editando.categoria}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditando(null)}
                className="p-1.5 rounded-lg hover:bg-surface-container dark:hover:bg-[#203342] text-outline cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSalvar} className="p-6 space-y-4 text-xs">
              {erroForm && (
                <div className="rounded-xl bg-error-container text-on-error-container px-3.5 py-2.5 font-medium">
                  {erroForm}
                </div>
              )}

              {modoModal === 'estado' ? (
                <div className="space-y-2">
                  <label className="font-semibold text-on-surface dark:text-[#F0F5F8] block">
                    Estado do Painel
                  </label>
                  <div className="grid grid-cols-2 gap-2.5">
                    {(['VALIDACAO', 'PRODUCAO'] as Ambiente[]).map((st) => (
                      <button
                        key={st}
                        type="button"
                        onClick={() => setFormEstado(st)}
                        className={`py-2.5 px-3 rounded-xl border text-xs font-bold transition cursor-pointer ${
                          formEstado === st
                            ? 'bg-primary text-on-primary border-primary'
                            : 'bg-surface-container dark:bg-[#203342] text-on-surface dark:text-[#F0F5F8] border-transparent hover:border-outline-variant'
                        }`}
                      >
                        {AMBIENTE_LABELS[st]}
                      </button>
                    ))}
                  </div>
                  <p className="text-[11px] text-outline">
                    Para voltar para Produção, todas as atividades vinculadas no Artia precisam estar concluídas.
                  </p>
                </div>
              ) : (
                <>
                  <label className="block space-y-1">
                    <span className="font-semibold text-on-surface dark:text-[#F0F5F8]">
                      Chamado da mudança (número GLPI ou link https://) *
                    </span>
                    <input
                      type="text"
                      required
                      value={formChamado}
                      onChange={(e) => setFormChamado(e.target.value)}
                      placeholder="Ex.: 9257 ou https://..."
                      className="w-full bg-surface-container dark:bg-[#203342] text-on-surface dark:text-[#F0F5F8] rounded-lg px-3 py-2 border-none focus:outline-none focus:ring-2 focus:ring-primary/40"
                    />
                  </label>

                  <label className="block space-y-1">
                    <span className="font-semibold text-on-surface dark:text-[#F0F5F8]">
                      Link de validação do chamado (https://)
                    </span>
                    <input
                      type="url"
                      value={formLinkValidacao}
                      onChange={(e) => setFormLinkValidacao(e.target.value)}
                      placeholder="https://..."
                      className="w-full bg-surface-container dark:bg-[#203342] text-on-surface dark:text-[#F0F5F8] rounded-lg px-3 py-2 border-none focus:outline-none focus:ring-2 focus:ring-primary/40"
                    />
                  </label>

                  <label className="block space-y-1">
                    <span className="font-semibold text-on-surface dark:text-[#F0F5F8]">
                      Link do Commit (opcional, https://)
                    </span>
                    <input
                      type="url"
                      value={formCommit}
                      onChange={(e) => setFormCommit(e.target.value)}
                      placeholder="https://github.com/..."
                      className="w-full bg-surface-container dark:bg-[#203342] text-on-surface dark:text-[#F0F5F8] rounded-lg px-3 py-2 border-none focus:outline-none focus:ring-2 focus:ring-primary/40"
                    />
                  </label>

                  <ActivitySearchPicker
                    atividades={atividadesDisponiveis}
                    value={formAtividadeVinculo}
                    onChange={setFormAtividadeVinculo}
                  />

                  <label className="block space-y-1">
                    <span className="font-semibold text-on-surface dark:text-[#F0F5F8]">
                      Observação (opcional)
                    </span>
                    <textarea
                      rows={2}
                      value={formObservacao}
                      onChange={(e) => setFormObservacao(e.target.value)}
                      placeholder="Detalhes da validação ou publicação..."
                      className="w-full bg-surface-container dark:bg-[#203342] text-on-surface dark:text-[#F0F5F8] rounded-lg px-3 py-2 border-none focus:outline-none focus:ring-2 focus:ring-primary/40"
                    />
                  </label>
                </>
              )}

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditando(null)}
                  className="px-4 py-2 rounded-lg text-xs font-medium bg-surface-container dark:bg-[#203342] text-on-surface dark:text-[#F0F5F8] cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={salvando}
                  className="px-4 py-2 rounded-lg text-xs font-semibold bg-primary hover:opacity-90 text-on-primary cursor-pointer disabled:opacity-50"
                >
                  {salvando
                    ? 'Salvando...'
                    : modoModal === 'chamado'
                      ? 'Anexar Chamado (Validação)'
                      : modoModal === 'editar-chamado'
                        ? 'Salvar Alterações'
                        : 'Salvar Estado'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </section>
  );
}
