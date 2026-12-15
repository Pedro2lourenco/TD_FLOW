import React, { useEffect, useRef, useState } from 'react';
import { AlertCircle, Camera, Trash2, Upload, X, ZoomIn } from 'lucide-react';
import { api, ApiError } from '../api';
import { Usuario } from '../types';
import { UserAvatar } from './UserAvatar';

export interface ProfilePhotoModalProps {
  readonly usuario: Usuario;
  readonly onClose: () => void;
  readonly onUpdated: (usuario: Usuario) => void;
}

const ACCEPTED_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MAX_INPUT_BYTES = 5 * 1024 * 1024; // 5MB antes do recorte
const OUTPUT_SIZE = 256;

export const ProfilePhotoModal: React.FC<ProfilePhotoModalProps> = ({
  usuario,
  onClose,
  onUpdated,
}) => {
  const [imageEl, setImageEl] = useState<HTMLImageElement | null>(null);
  const [zoom, setZoom] = useState(1);
  const [offsetX, setOffsetX] = useState(0);
  const [offsetY, setOffsetY] = useState(0);
  const [saving, setSaving] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Redesenha o recorte quadrado em tempo real no canvas
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !imageEl) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.clearRect(0, 0, OUTPUT_SIZE, OUTPUT_SIZE);

    const baseScale = Math.max(
      OUTPUT_SIZE / imageEl.naturalWidth,
      OUTPUT_SIZE / imageEl.naturalHeight
    );
    const scale = baseScale * zoom;
    const drawW = imageEl.naturalWidth * scale;
    const drawH = imageEl.naturalHeight * scale;

    const maxPanX = Math.max(0, (drawW - OUTPUT_SIZE) / 2);
    const maxPanY = Math.max(0, (drawH - OUTPUT_SIZE) / 2);

    const dx = (OUTPUT_SIZE - drawW) / 2 + (offsetX / 100) * maxPanX;
    const dy = (OUTPUT_SIZE - drawH) / 2 + (offsetY / 100) * maxPanY;

    ctx.drawImage(imageEl, dx, dy, drawW, drawH);
  }, [imageEl, zoom, offsetX, offsetY]);

  function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    setErro(null);
    const file = e.target.files?.[0];
    if (!file) return;

    if (!ACCEPTED_TYPES.has(file.type)) {
      setErro('Formato não suportado. Selecione uma imagem JPG, PNG ou WebP.');
      return;
    }

    if (file.size > MAX_INPUT_BYTES) {
      setErro('A imagem selecionada excede 5 MB.');
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        setImageEl(img);
        setZoom(1);
        setOffsetX(0);
        setOffsetY(0);
      };
      img.onerror = () => setErro('Não foi possível ler a imagem selecionada.');
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  }

  async function handleSalvarFoto() {
    if (!canvasRef.current || !imageEl) return;
    setErro(null);
    setSaving(true);
    try {
      const dataUrl = canvasRef.current.toDataURL('image/webp', 0.85);
      const { usuario: atualizado } = await api.atualizarFotoPerfil(dataUrl);
      onUpdated(atualizado);
    } catch (err) {
      setErro(
        err instanceof ApiError ? err.message : 'Erro ao salvar foto de perfil.'
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleRemoverFoto() {
    setErro(null);
    setSaving(true);
    try {
      const { usuario: atualizado } = await api.atualizarFotoPerfil(null);
      onUpdated(atualizado);
    } catch (err) {
      setErro(
        err instanceof ApiError ? err.message : 'Erro ao remover foto de perfil.'
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#141218]/65 backdrop-blur-xs p-4">
      <div className="bg-surface-container-lowest dark:bg-[#1d1b20] rounded-2xl shadow-2xl border border-outline-variant/40 dark:border-[#494551] w-full max-w-md overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-outline-variant/30 dark:border-[#494551]/60 bg-surface-container-low dark:bg-[#211f26]">
          <div className="flex items-center gap-2">
            <Camera className="h-4 w-4 text-primary dark:text-inverse-primary" />
            <h2 className="text-sm font-bold text-on-surface dark:text-[#e6e0e9]">
              Foto de Perfil
            </h2>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-outline hover:text-on-surface dark:hover:text-[#e6e0e9] hover:bg-surface-container dark:hover:bg-[#2b2930] transition cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-6 space-y-5">
          {erro && (
            <div className="flex items-start gap-2 rounded-lg bg-error-container dark:bg-[#93000a]/30 border border-error/30 p-3 text-xs font-medium text-on-error-container dark:text-[#ffdad6]">
              <AlertCircle className="h-4 w-4 mt-0.5 shrink-0" />
              <span>{erro}</span>
            </div>
          )}

          {/* Pré-visualização circular */}
          <div className="flex flex-col items-center gap-3">
            {imageEl ? (
              <div className="relative h-40 w-40 rounded-full overflow-hidden border-2 border-primary dark:border-inverse-primary shadow-md bg-surface-container dark:bg-[#2b2930]">
                <canvas
                  ref={canvasRef}
                  width={OUTPUT_SIZE}
                  height={OUTPUT_SIZE}
                  className="h-full w-full"
                />
              </div>
            ) : (
              <UserAvatar
                nome={usuario.nome}
                fotoPerfilUrl={usuario.fotoPerfilUrl}
                className="h-28 w-28 text-2xl"
              />
            )}

            <input
              ref={fileInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={handleFileSelect}
              className="hidden"
            />

            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-surface-container dark:bg-[#2b2930] hover:bg-surface-container-high dark:hover:bg-[#322f35] text-xs font-semibold text-on-surface dark:text-[#e6e0e9] transition cursor-pointer"
            >
              <Upload className="h-3.5 w-3.5" />
              {imageEl ? 'Escolher outra imagem' : 'Enviar imagem (JPG, PNG, WebP)'}
            </button>
          </div>

          {/* Controles de enquadramento / recorte quando uma imagem é carregada */}
          {imageEl && (
            <div className="space-y-3 rounded-xl bg-surface-container-low dark:bg-[#211f26] p-4 border border-outline-variant/30 dark:border-[#494551]/60">
              <div className="space-y-1">
                <div className="flex items-center justify-between text-xs text-on-surface-variant dark:text-[#cbc4d2]">
                  <span className="inline-flex items-center gap-1 font-medium">
                    <ZoomIn className="h-3.5 w-3.5" /> Zoom
                  </span>
                  <span className="font-mono">{zoom.toFixed(1)}x</span>
                </div>
                <input
                  type="range"
                  min={1}
                  max={2.5}
                  step={0.05}
                  value={zoom}
                  onChange={(e) => setZoom(Number(e.target.value))}
                  className="w-full accent-primary"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-[11px] font-medium text-on-surface-variant dark:text-[#cbc4d2]">
                    Posição horizontal
                  </label>
                  <input
                    type="range"
                    min={-100}
                    max={100}
                    value={offsetX}
                    onChange={(e) => setOffsetX(Number(e.target.value))}
                    className="w-full accent-primary"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[11px] font-medium text-on-surface-variant dark:text-[#cbc4d2]">
                    Posição vertical
                  </label>
                  <input
                    type="range"
                    min={-100}
                    max={100}
                    value={offsetY}
                    onChange={(e) => setOffsetY(Number(e.target.value))}
                    className="w-full accent-primary"
                  />
                </div>
              </div>
            </div>
          )}

          <div className="flex items-center justify-between gap-2 pt-2 border-t border-outline-variant/30 dark:border-[#494551]/60">
            {usuario.fotoPerfilUrl ? (
              <button
                type="button"
                disabled={saving}
                onClick={handleRemoverFoto}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold text-error dark:text-[#ffb4ab] hover:bg-error-container/50 dark:hover:bg-[#93000a]/30 transition cursor-pointer disabled:opacity-50"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Deixar sem foto
              </button>
            ) : (
              <span className="text-[11px] text-outline">
                Sem foto (exibindo iniciais)
              </span>
            )}

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-3.5 py-2 rounded-lg border border-outline-variant/50 dark:border-[#494551] text-xs font-medium text-on-surface-variant dark:text-[#cbc4d2] hover:bg-surface-container dark:hover:bg-[#2b2930] transition cursor-pointer"
              >
                Fechar
              </button>
              {imageEl && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={handleSalvarFoto}
                  className="px-4 py-2 rounded-lg bg-primary hover:opacity-90 dark:bg-primary-container text-on-primary text-xs font-semibold transition cursor-pointer disabled:opacity-50"
                >
                  {saving ? 'Salvando...' : 'Salvar foto'}
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
