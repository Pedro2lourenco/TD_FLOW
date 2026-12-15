import React, { useState } from 'react';
import { AlertCircle, Lock, Mail, Moon, Sun, UserPlus } from 'lucide-react';
import { FlowSyncLogo } from './FlowSyncLogo';
import { api, ApiError } from '../api';
import { Theme } from '../hooks/useTheme';
import { Usuario } from '../types';

export interface LoginScreenProps {
  readonly onLoginSuccess: (usuario: Usuario) => void;
  readonly onOpenRegister: () => void;
  readonly theme: Theme;
  readonly onToggleTheme: () => void;
}

export const LoginScreen: React.FC<LoginScreenProps> = ({
  onLoginSuccess,
  onOpenRegister,
  theme,
  onToggleTheme,
}) => {
  const [email, setEmail] = useState('');
  const [senha, setSenha] = useState('');
  const [loading, setLoading] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setErro(null);
    setLoading(true);
    try {
      const { usuario } = await api.login(email, senha);
      onLoginSuccess(usuario);
    } catch (err) {
      if (err instanceof ApiError) {
        setErro(err.message);
      } else {
        setErro('Não foi possível conectar ao servidor.');
      }
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen flex flex-col bg-background dark:bg-[#141218] text-on-background dark:text-[#e6e0e9] transition-colors">
      {/* Barra superior com seletor de tema */}
      <div className="w-full max-w-7xl mx-auto px-4 sm:px-8 h-16 flex items-center justify-end">
        <button
          type="button"
          onClick={onToggleTheme}
          title={
            theme === 'dark'
              ? 'Alternar para Modo Claro'
              : 'Alternar para Modo Escuro'
          }
          className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-surface-container-low dark:bg-[#211f26] border border-outline-variant/40 dark:border-[#494551] text-xs font-medium text-on-surface-variant dark:text-[#cbc4d2] hover:bg-surface-container dark:hover:bg-[#2b2930] transition cursor-pointer"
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

      {/* Conteúdo centralizado */}
      <div className="flex-1 flex items-center justify-center px-4 pb-12">
        <div className="w-full max-w-md space-y-6">
          <div className="flex flex-col items-center text-center space-y-2.5">
            <FlowSyncLogo className="h-12 w-12 rounded-xl shadow-sm" />
            <div>
              <h1 className="text-xl font-bold tracking-tight text-primary dark:text-inverse-primary">
                FlowSync
              </h1>
              <p className="text-xs text-on-surface-variant dark:text-[#cbc4d2] mt-0.5">
                Gestão Técnica de Atividades • Artia &amp; GLPI
              </p>
            </div>
          </div>

          <div className="bg-surface-container-lowest dark:bg-[#1d1b20] rounded-xl border border-outline-variant/40 dark:border-[#494551]/70 shadow-sm p-6 sm:p-7 space-y-5">
            <form onSubmit={handleSubmit} className="space-y-4">
              {erro && (
                <div className="flex items-start gap-2 rounded-lg bg-error-container dark:bg-[#93000a]/30 border border-error/30 p-3 text-xs font-medium text-on-error-container dark:text-[#ffdad6]">
                  <AlertCircle className="h-4 w-4 mt-0.5 shrink-0" />
                  <span>{erro}</span>
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-on-surface-variant dark:text-[#cbc4d2] mb-1.5">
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
                    className="w-full pl-9 pr-3 py-2 rounded-lg bg-surface-container-low dark:bg-[#211f26] border border-outline-variant/50 dark:border-[#494551] text-sm text-on-surface dark:text-[#e6e0e9] placeholder:text-outline focus:outline-none focus:ring-2 focus:ring-primary/30 dark:focus:ring-inverse-primary/30 focus:border-primary dark:focus:border-inverse-primary transition"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-on-surface-variant dark:text-[#cbc4d2] mb-1.5">
                  Senha
                </label>
                <div className="relative">
                  <Lock className="h-4 w-4 text-outline absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={senha}
                    onChange={(e) => setSenha(e.target.value)}
                    placeholder="••••••••"
                    className="w-full pl-9 pr-3 py-2 rounded-lg bg-surface-container-low dark:bg-[#211f26] border border-outline-variant/50 dark:border-[#494551] text-sm text-on-surface dark:text-[#e6e0e9] placeholder:text-outline focus:outline-none focus:ring-2 focus:ring-primary/30 dark:focus:ring-inverse-primary/30 focus:border-primary dark:focus:border-inverse-primary transition"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full py-2.5 px-4 rounded-lg bg-primary hover:opacity-90 dark:bg-primary-container dark:hover:bg-primary text-on-primary font-semibold text-sm transition shadow-sm cursor-pointer disabled:opacity-60"
              >
                {loading ? 'Autenticando...' : 'Entrar no FlowSync'}
              </button>
            </form>

            <div className="pt-4 border-t border-outline-variant/30 dark:border-[#494551]/60 flex items-center justify-between gap-2 text-xs">
              <span className="text-on-surface-variant dark:text-[#cbc4d2]">
                Primeiro acesso?
              </span>
              <button
                type="button"
                onClick={onOpenRegister}
                className="inline-flex items-center gap-1.5 font-semibold text-primary dark:text-inverse-primary hover:underline cursor-pointer"
              >
                <UserPlus className="h-3.5 w-3.5" />
                Criar conta
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
