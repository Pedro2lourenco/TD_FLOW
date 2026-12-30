import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Bell,
  Check,
  CheckCircle2,
  ExternalLink,
  MessageSquare,
  RefreshCw,
  Search,
  Send,
  ShieldAlert,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { api, ApiError } from '../api';
import {
  ArtiaActivityComment,
  ArtiaCommentNotifiableUser,
  ArtiaContextResult,
  Atividade,
  formatDateTime,
} from '../types';

export interface ComentariosAtividadeModalProps {
  readonly atividade: Atividade;
  readonly artiaContexto: ArtiaContextResult | null;
  readonly onCommented?: () => void;
  readonly onClose: () => void;
}

function extrairArtiaId(atividade: Atividade): string | null {
  if (atividade.id.startsWith('artia:')) {
    return atividade.id.replace(/^artia:/, '');
  }
  if (!atividade.linkArtia) return null;
  const m = atividade.linkArtia.match(/(\d+)(?:\/?$|\?)/);
  return m ? m[1] : null;
}

export const ComentariosAtividadeModal: React.FC<ComentariosAtividadeModalProps> = ({
  atividade,
  artiaContexto,
  onCommented,
  onClose,
}) => {
  const artiaActivityId = useMemo(() => extrairArtiaId(atividade), [atividade]);
  const artiaReadOnly = Boolean(artiaContexto?.readOnly);

  const [comentarios, setComentarios] = useState<ArtiaActivityComment[]>([]);
  const [usuariosNotificaveis, setUsuariosNotificaveis] = useState<ArtiaCommentNotifiableUser[]>(
    []
  );
  const [totalCount, setTotalCount] = useState(0);
  const [loading, setLoading] = useState(false);
  const [sending, setSending] = useState(false);
  const [texto, setTexto] = useState('');
  const [notificarIds, setNotificarIds] = useState<number[]>([]);
  const [buscaUsuario, setBuscaUsuario] = useState('');
  const [seletorNotificarAberto, setSeletorNotificarAberto] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);

  const carregarComentarios = useCallback(async () => {
    if (!artiaActivityId) return;
    setLoading(true);
    setErro(null);
    try {
      const res = await api.listarComentariosAtividadeArtia(artiaActivityId);
      setComentarios(res.comentarios);
      setTotalCount(res.totalCount);
      setUsuariosNotificaveis(res.usuariosNotificaveis ?? []);
    } catch (err) {
      setErro(
        err instanceof ApiError
          ? err.message
          : 'Não foi possível carregar os comentários da atividade no Artia.'
      );
    } finally {
      setLoading(false);
    }
  }, [artiaActivityId]);

  useEffect(() => {
    void carregarComentarios();
  }, [carregarComentarios]);

  const usuariosPorId = useMemo(
    () => new Map(usuariosNotificaveis.map((u) => [u.userId, u])),
    [usuariosNotificaveis]
  );

  const participantesAtividadeIds = useMemo(
    () => usuariosNotificaveis.filter((u) => u.naAtividade).map((u) => u.userId),
    [usuariosNotificaveis]
  );

  const usuariosFiltrados = useMemo(() => {
    const q = buscaUsuario.trim().toLowerCase();
    if (!q) return usuariosNotificaveis;
    return usuariosNotificaveis.filter((u) => u.name.toLowerCase().includes(q));
  }, [usuariosNotificaveis, buscaUsuario]);

  const todosDaAtividadeSelecionados =
    participantesAtividadeIds.length > 0 &&
    participantesAtividadeIds.every((id) => notificarIds.includes(id));

  function toggleUsuarioNotificar(userId: number) {
    setNotificarIds((prev) =>
      prev.includes(userId) ? prev.filter((id) => id !== userId) : [...prev, userId]
    );
  }

  function toggleTodosDaAtividade() {
    if (participantesAtividadeIds.length === 0) return;
    setNotificarIds((prev) => {
      if (participantesAtividadeIds.every((id) => prev.includes(id))) {
        return prev.filter((id) => !participantesAtividadeIds.includes(id));
      }
      return Array.from(new Set([...prev, ...participantesAtividadeIds]));
    });
  }

  async function enviarComentario() {
    if (!artiaActivityId || !texto.trim() || sending || artiaReadOnly) return;
    setSending(true);
    setErro(null);
    setAviso(null);
    try {
      const qtdNotificados = notificarIds.length;
      await api.comentarAtividadeArtia(artiaActivityId, texto.trim(), notificarIds);
      setTexto('');
      setNotificarIds([]);
      setBuscaUsuario('');
      setSeletorNotificarAberto(false);
      setAviso(
        qtdNotificados > 0
          ? `Comentário enviado ao Artia com notificação para ${qtdNotificados} ${
              qtdNotificados === 1 ? 'usuário' : 'usuários'
            }.`
          : 'Comentário enviado diretamente para a atividade no Artia.'
      );
      await carregarComentarios();
      onCommented?.();
    } catch (err) {
      setErro(
        err instanceof ApiError
          ? err.message
          : 'Não foi possível enviar o comentário ao Artia.'
      );
    } finally {
      setSending(false);
    }
  }

  async function handleConfirmarExclusao(commentId: string) {
    if (!artiaActivityId || artiaReadOnly) return;
    setDeletingId(commentId);
    setErro(null);
    setAviso(null);
    try {
      await api.apagarComentarioAtividadeArtia(artiaActivityId, commentId);
      setConfirmDeleteId(null);
      setAviso('Comentário excluído do Artia com sucesso.');
      await carregarComentarios();
      onCommented?.();
    } catch (err) {
      setErro(
        err instanceof ApiError
          ? err.message
          : 'Não foi possível excluir o comentário no Artia.'
      );
    } finally {
      setDeletingId(null);
    }
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    void enviarComentario();
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0E1922]/65 backdrop-blur-xs p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="bg-surface-container-lowest dark:bg-[#15232F] rounded-2xl shadow-2xl border border-outline-variant/40 dark:border-[#2C4457] w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden">
        {/* Cabeçalho */}
        <div className="flex items-center justify-between gap-3 px-6 py-4 border-b border-outline-variant/30 dark:border-[#2C4457]/60 bg-surface-container-low dark:bg-[#1C2D3B]">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="h-9 w-9 rounded-lg bg-primary text-on-primary flex items-center justify-center shrink-0">
              <MessageSquare className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-bold text-on-surface dark:text-[#F0F5F8] truncate">
                Comentários da atividade
              </h2>
              <div className="flex flex-wrap items-center gap-2 text-xs text-on-surface-variant dark:text-[#9AB3C4]">
                <span className="truncate max-w-[380px]" title={atividade.titulo}>
                  {atividade.titulo}
                </span>
                {atividade.linkArtia && (
                  <a
                    href={atividade.linkArtia}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-primary dark:text-inverse-primary hover:underline shrink-0"
                  >
                    Artia {artiaActivityId ? `#${artiaActivityId}` : ''}
                    <ExternalLink className="h-3 w-3" />
                  </a>
                )}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar comentários"
            className="p-1.5 rounded-lg text-outline hover:text-on-surface dark:hover:text-[#F0F5F8] hover:bg-surface-container dark:hover:bg-[#203342] transition cursor-pointer shrink-0"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-6 overflow-y-auto space-y-5">
          {artiaReadOnly && (
            <div className="flex items-start gap-2.5 rounded-xl bg-amber-500/12 border border-amber-500/35 px-4 py-3 text-xs text-amber-900 dark:text-amber-200">
              <ShieldAlert className="h-4 w-4 mt-0.5 shrink-0" />
              <span>
                <strong>Modo somente leitura ativo (ARTIA_READ_ONLY=true):</strong> você pode ler os
                comentários, mas envio e exclusão ficam bloqueados até configurar{' '}
                <code>ARTIA_READ_ONLY=false</code>.
              </span>
            </div>
          )}

          {erro && (
            <div className="flex items-start gap-2 rounded-lg bg-error-container dark:bg-[#6E1C07]/30 border border-error/30 p-3 text-xs font-medium text-on-error-container dark:text-[#FAD4C8]">
              <AlertCircle className="h-4 w-4 mt-0.5 shrink-0" />
              <span>{erro}</span>
            </div>
          )}

          {aviso && (
            <div className="flex items-start gap-2 rounded-lg bg-secondary-container/60 dark:bg-primary/20 border border-primary/20 p-3 text-xs font-medium text-on-secondary-fixed dark:text-inverse-primary">
              <CheckCircle2 className="h-4 w-4 mt-0.5 shrink-0" />
              <span>{aviso}</span>
            </div>
          )}

          {!artiaActivityId ? (
            <div className="py-8 text-center text-xs text-outline">
              Esta atividade não possui vínculo válido com o Artia para comentários.
            </div>
          ) : (
            <>
              {/* Formulário de novo comentário + seleção de usuários notificados */}
              <form onSubmit={handleSubmit} className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs font-semibold text-on-surface-variant dark:text-[#9AB3C4]">
                    Novo comentário no Artia
                  </label>
                  <span className="text-[11px] text-outline tabular-nums">
                    {texto.length}/2000
                  </span>
                </div>

                <textarea
                  rows={3}
                  required
                  maxLength={2000}
                  disabled={sending || artiaReadOnly}
                  value={texto}
                  onChange={(e) => setTexto(e.target.value)}
                  onKeyDown={(e) => {
                    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                      e.preventDefault();
                      void enviarComentario();
                    }
                  }}
                  placeholder="Escreva uma atualização, observação ou encaminhamento diretamente na atividade... (Ctrl+Enter para enviar)"
                  className="w-full px-3 py-2.5 rounded-xl border border-outline-variant/50 dark:border-[#2C4457] bg-surface-container-low dark:bg-[#1C2D3B] text-sm text-on-surface dark:text-[#F0F5F8] placeholder:text-outline focus:outline-none focus:ring-2 focus:ring-primary/30 dark:focus:ring-inverse-primary/30 disabled:opacity-60"
                />

                {/* Seleção de usuários que receberão notificação do comentário */}
                <div className="rounded-xl border border-outline-variant/40 dark:border-[#2C4457]/70 bg-surface-container-low/60 dark:bg-[#1C2D3B]/60 p-3 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <button
                      type="button"
                      disabled={artiaReadOnly}
                      onClick={() => setSeletorNotificarAberto((prev) => !prev)}
                      className="inline-flex items-center gap-1.5 text-xs font-semibold text-on-surface dark:text-[#F0F5F8] hover:text-primary dark:hover:text-inverse-primary transition cursor-pointer disabled:opacity-50"
                    >
                      <Bell className="h-3.5 w-3.5 text-primary dark:text-inverse-primary" />
                      <span>
                        Notificar usuários
                        {notificarIds.length > 0 ? ` (${notificarIds.length})` : ' (opcional)'}
                      </span>
                    </button>

                    <div className="flex flex-wrap items-center gap-1.5">
                      {participantesAtividadeIds.length > 0 && !artiaReadOnly && (
                        <button
                          type="button"
                          onClick={toggleTodosDaAtividade}
                          className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-semibold transition cursor-pointer ${
                            todosDaAtividadeSelecionados
                              ? 'bg-primary text-on-primary'
                              : 'bg-surface-container dark:bg-[#203342] text-on-surface-variant dark:text-[#9AB3C4] hover:text-on-surface dark:hover:text-[#F0F5F8]'
                          }`}
                        >
                          <Users className="h-3 w-3" />
                          Todos da atividade ({participantesAtividadeIds.length})
                        </button>
                      )}

                      {!artiaReadOnly && (
                        <button
                          type="button"
                          onClick={() => setSeletorNotificarAberto((prev) => !prev)}
                          className="px-2 py-1 rounded-lg text-[11px] font-medium bg-surface-container dark:bg-[#203342] hover:bg-surface-container-high dark:hover:bg-[#2F475A] text-on-surface dark:text-[#F0F5F8] transition cursor-pointer"
                        >
                          {seletorNotificarAberto ? 'Ocultar lista' : 'Escolher pessoas'}
                        </button>
                      )}

                      {notificarIds.length > 0 && !artiaReadOnly && (
                        <button
                          type="button"
                          onClick={() => setNotificarIds([])}
                          className="px-2 py-1 rounded-lg text-[11px] font-medium text-outline hover:text-on-surface dark:hover:text-[#F0F5F8] transition cursor-pointer"
                        >
                          Limpar
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Chips dos usuários selecionados */}
                  {notificarIds.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {notificarIds.map((uid) => {
                        const u = usuariosPorId.get(uid);
                        return (
                          <span
                            key={uid}
                            className="inline-flex items-center gap-1 pl-2.5 pr-1.5 py-0.5 rounded-full bg-primary/12 dark:bg-primary/25 text-primary dark:text-inverse-primary text-[11px] font-semibold"
                          >
                            <span>{u?.name ?? `Usuário #${uid}`}</span>
                            <button
                              type="button"
                              onClick={() => toggleUsuarioNotificar(uid)}
                              aria-label={`Remover ${u?.name ?? uid}`}
                              className="p-0.5 rounded-full hover:bg-primary/20 cursor-pointer"
                            >
                              <X className="h-3 w-3" />
                            </button>
                          </span>
                        );
                      })}
                    </div>
                  )}

                  {/* Lista buscável de pessoas notificáveis */}
                  {seletorNotificarAberto && !artiaReadOnly && (
                    <div className="space-y-2 pt-1">
                      <div className="relative">
                        <Search className="h-3.5 w-3.5 text-outline absolute left-2.5 top-1/2 -translate-y-1/2" />
                        <input
                          type="text"
                          value={buscaUsuario}
                          onChange={(e) => setBuscaUsuario(e.target.value)}
                          placeholder="Filtrar pessoa por nome..."
                          className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-outline-variant/40 dark:border-[#2C4457] bg-surface-container-lowest dark:bg-[#15232F] text-xs text-on-surface dark:text-[#F0F5F8] placeholder:text-outline focus:outline-none focus:ring-2 focus:ring-primary/30"
                        />
                      </div>

                      {usuariosFiltrados.length === 0 ? (
                        <p className="text-[11px] text-outline py-2 text-center">
                          {loading
                            ? 'Carregando usuários do Artia...'
                            : 'Nenhum usuário encontrado.'}
                        </p>
                      ) : (
                        <div className="max-h-40 overflow-y-auto divide-y divide-outline-variant/20 dark:divide-[#2C4457]/40 rounded-lg border border-outline-variant/30 dark:border-[#2C4457]/60 bg-surface-container-lowest dark:bg-[#15232F]">
                          {usuariosFiltrados.map((u) => {
                            const selecionado = notificarIds.includes(u.userId);
                            return (
                              <button
                                key={u.userId}
                                type="button"
                                onClick={() => toggleUsuarioNotificar(u.userId)}
                                className={`w-full flex items-center justify-between gap-2 px-3 py-1.5 text-left text-xs transition cursor-pointer ${
                                  selecionado
                                    ? 'bg-primary/10 dark:bg-primary/20 text-on-surface dark:text-[#F0F5F8] font-semibold'
                                    : 'text-on-surface-variant dark:text-[#9AB3C4] hover:bg-surface-container dark:hover:bg-[#1C2D3B]'
                                }`}
                              >
                                <span className="flex items-center gap-2 min-w-0">
                                  <span
                                    className={`h-4 w-4 rounded flex items-center justify-center border shrink-0 ${
                                      selecionado
                                        ? 'bg-primary border-primary text-on-primary'
                                        : 'border-outline-variant dark:border-[#3A566C]'
                                    }`}
                                  >
                                    {selecionado && <Check className="h-3 w-3" />}
                                  </span>
                                  <span className="truncate">{u.name}</span>
                                </span>
                                {u.naAtividade && (
                                  <span className="px-1.5 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-500/12 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 shrink-0">
                                    Na atividade
                                  </span>
                                )}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}
                </div>

                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] text-outline">
                    {artiaContexto?.artiaUser
                      ? `Publicando como ${artiaContexto.artiaUser.name}`
                      : 'Publicação direta no Artia, sem lançamento de horas.'}
                  </span>
                  <button
                    type="submit"
                    disabled={sending || !texto.trim() || artiaReadOnly}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-primary hover:bg-primary-container text-on-primary text-xs font-semibold shadow-xs transition cursor-pointer disabled:opacity-50"
                  >
                    <Send className="h-3.5 w-3.5" />
                    {sending ? 'Enviando...' : 'Enviar comentário'}
                  </button>
                </div>
              </form>

              {/* Histórico de comentários da atividade no Artia */}
              <div className="pt-4 border-t border-outline-variant/30 dark:border-[#2C4457]/60 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-outline">
                    Histórico no Artia {totalCount > 0 ? `(${totalCount})` : ''}
                  </h3>
                  <button
                    type="button"
                    disabled={loading}
                    onClick={() => void carregarComentarios()}
                    title="Atualizar comentários"
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-medium text-on-surface-variant dark:text-[#9AB3C4] hover:text-primary dark:hover:text-inverse-primary hover:bg-surface-container dark:hover:bg-[#203342] transition cursor-pointer disabled:opacity-50"
                  >
                    <RefreshCw className={`h-3 w-3 ${loading ? 'animate-spin' : ''}`} />
                    Atualizar
                  </button>
                </div>

                {loading && comentarios.length === 0 ? (
                  <p className="text-xs text-outline py-4">Consultando comentários no Artia...</p>
                ) : comentarios.length === 0 ? (
                  <p className="text-xs text-outline py-3">
                    Nenhum comentário registrado nesta atividade no Artia ainda.
                  </p>
                ) : (
                  <div className="space-y-2.5">
                    {comentarios.map((c) => {
                      const confirmando = confirmDeleteId === c.id;
                      const apagando = deletingId === c.id;

                      return (
                        <div
                          key={c.id}
                          className="rounded-xl bg-surface-container-low dark:bg-[#1C2D3B] border border-outline-variant/30 dark:border-[#2C4457]/60 p-3.5 space-y-2"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                            <div className="flex flex-wrap items-center gap-2 min-w-0">
                              <span className="font-semibold text-on-surface dark:text-[#F0F5F8]">
                                {c.authorName || 'Usuário Artia'}
                              </span>
                              <span className="text-outline tabular-nums">
                                {formatDateTime(c.createdAt)}
                              </span>
                            </div>

                            {c.canDelete && !artiaReadOnly && (
                              <div className="flex items-center gap-1 shrink-0">
                                {confirmando ? (
                                  <>
                                    <button
                                      type="button"
                                      disabled={apagando}
                                      onClick={() => void handleConfirmarExclusao(c.id)}
                                      className="px-2 py-1 rounded-lg bg-error text-on-error text-[10px] font-bold hover:opacity-90 transition cursor-pointer disabled:opacity-50"
                                    >
                                      {apagando ? 'Excluindo...' : 'Confirmar'}
                                    </button>
                                    <button
                                      type="button"
                                      disabled={apagando}
                                      onClick={() => setConfirmDeleteId(null)}
                                      className="px-2 py-1 rounded-lg bg-surface-container dark:bg-[#203342] text-[10px] font-semibold text-on-surface dark:text-[#F0F5F8] cursor-pointer"
                                    >
                                      Cancelar
                                    </button>
                                  </>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteId(c.id)}
                                    title="Excluir meu comentário no Artia"
                                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-medium text-outline hover:text-error hover:bg-surface-container dark:hover:bg-[#203342] transition cursor-pointer"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                    <span>Excluir</span>
                                  </button>
                                )}
                              </div>
                            )}
                          </div>

                          <p className="text-xs text-on-surface-variant dark:text-[#CBD9E3] whitespace-pre-wrap break-words leading-relaxed">
                            {c.content || '—'}
                          </p>

                          {c.mentionedUsers.length > 0 && (
                            <div className="flex flex-wrap items-center gap-1.5 pt-1 text-[11px] text-outline">
                              <Bell className="h-3 w-3 text-primary dark:text-inverse-primary shrink-0" />
                              <span>Notificados:</span>
                              {c.mentionedUsers.map((nome) => (
                                <span
                                  key={nome}
                                  className="px-2 py-0.5 rounded-full bg-surface-container dark:bg-[#203342] text-on-surface-variant dark:text-[#9AB3C4] text-[10px] font-medium"
                                >
                                  {nome}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
