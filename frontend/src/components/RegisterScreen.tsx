import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Clock,
  KeyRound,
  Lock,
  Mail,
  Moon,
  RefreshCw,
  ShieldAlert,
  Sun,
  User,
} from 'lucide-react';
import { TFluxoLogo } from './FlowSyncLogo';
import { api, ApiError } from '../api';
import { Theme } from '../hooks/useTheme';
import { Usuario } from '../types';

export interface RegisterScreenProps {
  readonly onRegisterSuccess: (usuario: Usuario) => void;
  readonly onBackToLogin: () => void;
  readonly theme: Theme;
  readonly onToggleTheme: () => void;
}

function formatTimer(seconds: number): string {
  const safe = Math.max(0, seconds);
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export const RegisterScreen: React.FC<RegisterScreenProps> = ({
  onRegisterSuccess,
  onBackToLogin,
  theme,
  onToggleTheme,
}) => {
  const [etapa, setEtapa] = useState<'solicitar' | 'confirmar'>('solicitar');
  const [nome, setNome] = useState('');
  const [email, setEmail] = useState('');
  const [perfil, setPerfil] = useState<'COLABORADOR' | 'TECH_LEAD'>('COLABORADOR');
  const [techLeadInviteCode, setTechLeadInviteCode] = useState('');

  const [token, setToken] = useState('');
  const [senha, setSenha] = useState('');
  const [confirmarSenha, setConfirmarSenha] = useState('');

  const [destinoMascarado, setDestinoMascarado] = useState('');
  const [avisoEnvio, setAvisoEnvio] = useState<string | null>(null);
  const [segundosRestantes, setSegundosRestantes] = useState(0);

  const [loading, setLoading] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => {
    if (etapa !== 'confirmar' || segundosRestantes <= 0) return;
    const id = window.setInterval(() => {
      setSegundosRestantes((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(id);
  }, [etapa, segundosRestantes]);

  async function solicitarCodigo(e?: React.FormEvent) {
    if (e) e.preventDefault();
    setErro(null);
    setAvisoEnvio(null);
    setLoading(true);
    try {
      const res = await api.solicitarTokenCadastro({
        nome: nome.trim(),
        email: email.trim().toLowerCase(),
        perfil,
        techLeadInviteCode:
          perfil === 'TECH_LEAD' ? techLeadInviteCode.trim() : undefined,
      });

      const expiraMs = new Date(res.expiraEm).getTime() - Date.now();
      setSegundosRestantes(Math.max(1, Math.floor(expiraMs / 1000)));
      setDestinoMascarado(res.destinoMascarado);
      setAvisoEnvio(res.message);
      setToken('');
      setEtapa('confirmar');
    } catch (err) {
      if (err instanceof ApiError) {
        setErro(err.message);
      } else {
        setErro('Não foi possível solicitar o código de acesso.');
      }
    } finally {
      setLoading(false);
    }
  }

  async function handleConfirmar(e: React.FormEvent) {
    e.preventDefault();
    setErro(null);

    if (segundosRestantes <= 0) {
      setErro('O código expirou (limite de 5 minutos). Solicite um novo envio.');
      return;
    }

    if (senha !== confirmarSenha) {
      setErro('As senhas informadas não conferem.');
      return;
    }

    setLoading(true);
    try {
      const { usuario } = await api.confirmarCadastro({
        email: email.trim().toLowerCase(),
        token: token.trim(),
        senha,
      });
      onRegisterSuccess(usuario);
    } catch (err) {
      if (err instanceof ApiError) {
        setErro(err.message);
      } else {
        setErro('Não foi possível concluir o cadastro.');
      }
    } finally {
      setLoading(false);
    }
  }

  const inputClass =
    'w-full pl-9 pr-3 py-2 rounded-lg bg-surface-container-low dark:bg-[#1C2D3B] border border-outline-variant/50 dark:border-[#2C4457] text-sm text-on-surface dark:text-[#F0F5F8] placeholder:text-outline focus:outline-none focus:ring-2 focus:ring-primary/30 dark:focus:ring-inverse-primary/30 focus:border-primary dark:focus:border-inverse-primary transition';

  return (
    <div className="min-h-screen flex flex-col bg-background dark:bg-[#0E1922] text-on-background dark:text-[#F0F5F8] transition-colors">
      <div className="w-full max-w-7xl mx-auto px-4 sm:px-8 h-16 flex items-center justify-between">
        <button
          type="button"
          onClick={onBackToLogin}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-on-surface-variant dark:text-[#9AB3C4] hover:text-primary dark:hover:text-inverse-primary transition cursor-pointer"
        >
          <ArrowLeft className="h-4 w-4" />
          Voltar ao login
        </button>

        <button
          type="button"
          onClick={onToggleTheme}
          className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-surface-container-low dark:bg-[#1C2D3B] border border-outline-variant/40 dark:border-[#2C4457] text-xs font-medium text-on-surface-variant dark:text-[#9AB3C4] hover:bg-surface-container dark:hover:bg-[#203342] transition cursor-pointer"
        >
          {theme === 'dark' ? (
            <>
              <Sun className="h-3.5 w-3.5 text-tertiary-fixed-dim" />
              Modo Claro
            </>
          ) : (
            <>
              <Moon className="h-3.5 w-3.5 text-primary" />
              Modo Escuro
            </>
          )}
        </button>
      </div>

      <div className="flex-1 flex items-center justify-center px-4 pb-12">
        <div className="w-full max-w-md space-y-6">
          <div className="flex flex-col items-center text-center space-y-2.5">
            <TFluxoLogo variant="wordmark" className="h-9 sm:h-10" />
            <div className="inline-flex flex-col items-center">
              <h1 className="font-display text-base font-bold tracking-tight text-on-surface dark:text-[#F0F5F8]">
                Criar conta
              </h1>
              <span className="mt-1 h-0.5 w-8 rounded-full bg-accent-lime" />
            </div>
            <p className="text-xs text-on-surface-variant dark:text-[#9AB3C4]">
              {etapa === 'solicitar'
                ? 'Um código temporário (validade de 5 minutos) será enviado ao responsável.'
                : `Informe o código de 6 dígitos enviado para ${destinoMascarado}.`}
            </p>
          </div>

          <div className="bg-surface-container-lowest dark:bg-[#15232F] rounded-xl border border-outline-variant/40 dark:border-[#2C4457]/70 shadow-sm p-6 sm:p-7 space-y-4">
            {erro && (
              <div className="flex items-start gap-2 rounded-lg bg-error-container dark:bg-[#6E1C07]/30 border border-error/30 p-3 text-xs font-medium text-on-error-container dark:text-[#FAD4C8]">
                <AlertCircle className="h-4 w-4 mt-0.5 shrink-0" />
                <span>{erro}</span>
              </div>
            )}

            {avisoEnvio && etapa === 'confirmar' && (
              <div className="flex items-start gap-2 rounded-lg bg-secondary-container/60 dark:bg-primary/20 border border-primary/20 p-3 text-xs text-on-secondary-fixed dark:text-inverse-primary">
                <CheckCircle2 className="h-4 w-4 mt-0.5 shrink-0" />
                <span>{avisoEnvio}</span>
              </div>
            )}

            {etapa === 'solicitar' ? (
              <form onSubmit={solicitarCodigo} className="space-y-4">
                <div>
                  <label className="block text-xs font-semibold text-on-surface-variant dark:text-[#9AB3C4] mb-1.5">
                    Nome completo
                  </label>
                  <div className="relative">
                    <User className="h-4 w-4 text-outline absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      required
                      minLength={2}
                      value={nome}
                      onChange={(e) => setNome(e.target.value)}
                      placeholder="Seu nome"
                      className={inputClass}
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-on-surface-variant dark:text-[#9AB3C4] mb-1.5">
                    E-mail corporativo
                  </label>
                  <div className="relative">
                    <Mail className="h-4 w-4 text-outline absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="nome@empresa.com.br"
                      className={inputClass}
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-on-surface-variant dark:text-[#9AB3C4] mb-1.5">
                    Perfil de acesso
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setPerfil('COLABORADOR')}
                      className={`py-2 px-3 rounded-lg text-xs font-semibold border transition cursor-pointer ${
                        perfil === 'COLABORADOR'
                          ? 'bg-primary text-on-primary border-primary'
                          : 'bg-surface-container-low dark:bg-[#1C2D3B] text-on-surface-variant dark:text-[#9AB3C4] border-outline-variant/50 dark:border-[#2C4457]'
                      }`}
                    >
                      Colaborador
                    </button>
                    <button
                      type="button"
                      onClick={() => setPerfil('TECH_LEAD')}
                      className={`py-2 px-3 rounded-lg text-xs font-semibold border transition cursor-pointer ${
                        perfil === 'TECH_LEAD'
                          ? 'bg-primary text-on-primary border-primary'
                          : 'bg-surface-container-low dark:bg-[#1C2D3B] text-on-surface-variant dark:text-[#9AB3C4] border-outline-variant/50 dark:border-[#2C4457]'
                      }`}
                    >
                      Tech Lead (Restrito)
                    </button>
                  </div>
                </div>

                {perfil === 'TECH_LEAD' && (
                  <div className="rounded-lg bg-tertiary-fixed/40 dark:bg-tertiary/20 border border-tertiary/30 p-3 space-y-2.5">
                    <div className="flex items-start gap-2 text-xs text-on-tertiary-fixed dark:text-tertiary-fixed">
                      <ShieldAlert className="h-4 w-4 mt-0.5 shrink-0" />
                      <span>
                        Contas <strong>TECH_LEAD</strong> exigem o{' '}
                        <strong>Código de Convite de Liderança</strong> (além da
                        aprovação de 5 min), ou promoção posterior por uma Tech Lead
                        já cadastrada.
                      </span>
                    </div>
                    <div className="relative">
                      <KeyRound className="h-4 w-4 text-outline absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="password"
                        required
                        value={techLeadInviteCode}
                        onChange={(e) => setTechLeadInviteCode(e.target.value)}
                        placeholder="Código de convite TECH_LEAD"
                        className={inputClass}
                      />
                    </div>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full py-2.5 px-4 rounded-lg bg-primary hover:bg-primary-container disabled:opacity-60 text-on-primary font-semibold text-sm transition shadow-sm cursor-pointer"
                >
                  {loading
                    ? 'Enviando código ao responsável...'
                    : 'Solicitar código de acesso (5 min)'}
                </button>
              </form>
            ) : (
              <form onSubmit={handleConfirmar} className="space-y-4">
                <div className="flex items-center justify-between px-3 py-2 rounded-lg bg-surface-container-low dark:bg-[#1C2D3B] border border-outline-variant/40 dark:border-[#2C4457] text-xs">
                  <span className="inline-flex items-center gap-1.5 text-on-surface-variant dark:text-[#9AB3C4]">
                    <Clock className="h-3.5 w-3.5 text-primary dark:text-inverse-primary" />
                    Validade do código
                  </span>
                  <span
                    className={`font-mono font-bold tabular-nums ${
                      segundosRestantes > 0
                        ? 'text-primary dark:text-inverse-primary'
                        : 'text-error'
                    }`}
                  >
                    {segundosRestantes > 0
                      ? formatTimer(segundosRestantes)
                      : 'Expirado'}
                  </span>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-on-surface-variant dark:text-[#9AB3C4] mb-1.5">
                    Código temporário (6 dígitos)
                  </label>
                  <div className="relative">
                    <KeyRound className="h-4 w-4 text-outline absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      inputMode="numeric"
                      pattern="\d{6}"
                      maxLength={6}
                      required
                      value={token}
                      onChange={(e) =>
                        setToken(e.target.value.replace(/\D/g, '').slice(0, 6))
                      }
                      placeholder="000000"
                      className={`${inputClass} font-mono tracking-widest`}
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-on-surface-variant dark:text-[#9AB3C4] mb-1.5">
                    Defina sua senha (mín. 8 caracteres)
                  </label>
                  <div className="relative">
                    <Lock className="h-4 w-4 text-outline absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="password"
                      required
                      minLength={8}
                      maxLength={128}
                      value={senha}
                      onChange={(e) => setSenha(e.target.value)}
                      placeholder="••••••••"
                      className={inputClass}
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-on-surface-variant dark:text-[#9AB3C4] mb-1.5">
                    Confirmar senha
                  </label>
                  <div className="relative">
                    <Lock className="h-4 w-4 text-outline absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="password"
                      required
                      minLength={8}
                      maxLength={128}
                      value={confirmarSenha}
                      onChange={(e) => setConfirmarSenha(e.target.value)}
                      placeholder="••••••••"
                      className={inputClass}
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={loading || segundosRestantes <= 0}
                  className="w-full py-2.5 px-4 rounded-lg bg-primary hover:bg-primary-container disabled:opacity-50 text-on-primary font-semibold text-sm transition shadow-sm cursor-pointer"
                >
                  {loading ? 'Validando e criando conta...' : 'Concluir criação de conta'}
                </button>

                <div className="flex items-center justify-between pt-2 text-xs">
                  <button
                    type="button"
                    onClick={() => setEtapa('solicitar')}
                    className="text-outline hover:text-on-surface dark:hover:text-[#F0F5F8] cursor-pointer"
                  >
                    Alterar dados
                  </button>
                  <button
                    type="button"
                    disabled={loading}
                    onClick={() => solicitarCodigo()}
                    className="inline-flex items-center gap-1 font-semibold text-primary dark:text-inverse-primary hover:underline cursor-pointer"
                  >
                    <RefreshCw className="h-3 w-3" />
                    Solicitar novo código
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
