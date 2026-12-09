import { useState } from 'react';
import { getAuthRedirectUrl, supabase } from '../../services/supabase';
import { useAuth } from '../../context/useAuth';

interface AuthProps {
  initialIsLogin?: boolean;
  onClose: () => void;
}

export default function Auth({ initialIsLogin = true, onClose }: AuthProps) {
  const { continueAsGuest } = useAuth();
  const [isLogin, setIsLogin] = useState(initialIsLogin);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(''); 

    if (!email.trim() || !password.trim()) {
      setErrorMsg('Por favor, ingresa tu correo y contraseña.');
      return;
    }

    setLoading(true);

    try {
      if (isLogin) {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
        onClose(); 
      } else {
        const { error } = await supabase.auth.signUp({ email, password });
        if (error) throw error;
        setErrorMsg('Registro exitoso. Revisa tu correo electrónico para confirmar.');
      }
    } catch (error: unknown) {
      setErrorMsg(error instanceof Error ? error.message : 'Ocurrió un error de autenticación.');
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleLogin = async () => {
    setErrorMsg('');
    try {
      const { error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: { redirectTo: getAuthRedirectUrl() }
      });
      if (error) throw error;
    } catch (error: unknown) {
      setErrorMsg(error instanceof Error ? error.message : 'No se pudo iniciar sesión con Google.');
    }
  };

  // Apple Liquid Glass / Gothic styling parameters
  const hexagonClipPath = {
    clipPath: 'polygon(28px 0, calc(100% - 28px) 0, 100% 50%, calc(100% - 28px) 100%, 28px 100%, 0 50%)'
  };

  return (
    <div className="fixed inset-0 z-[9999] flex items-center justify-center overflow-y-auto bg-black/80 backdrop-blur-md p-3 sm:p-4 font-serif animate-fade-in">
      
      <div className="glass-panel liquid-form relative max-h-[90dvh] w-[92vw] max-w-md overflow-y-auto overscroll-contain rounded-[2rem] p-4 sm:p-8 md:p-12">
        
        <button 
          onClick={onClose}
          className="absolute top-4 right-4 text-gray-500 hover:text-white transition-colors bg-transparent border-none outline-none cursor-pointer w-8 h-8 flex items-center justify-center text-2xl hover:scale-110"
        >
          ×
        </button>

        <div className="flex justify-center gap-4 sm:gap-8 border-b border-white/10 mb-6 sm:mb-8 pb-4 mt-2">
          <button 
            onClick={() => { setIsLogin(true); setErrorMsg(''); }}
            className={`text-[9px] sm:text-[10px] tracking-[0.12em] sm:tracking-[0.3em] uppercase font-bold bg-transparent border-none outline-none cursor-pointer transition-colors relative ${isLogin ? 'text-white drop-shadow-[0_0_5px_rgba(255,255,255,0.5)]' : 'text-gray-500 hover:text-gray-300'}`}
          >
            Iniciar Sesión
            {isLogin && <div className="absolute -bottom-[17px] left-0 w-full h-[2px] bg-white shadow-[0_0_10px_rgba(255,255,255,0.8)]"></div>}
          </button>
          <button 
            onClick={() => { setIsLogin(false); setErrorMsg(''); }}
            className={`text-[9px] sm:text-[10px] tracking-[0.12em] sm:tracking-[0.3em] uppercase font-bold bg-transparent border-none outline-none cursor-pointer transition-colors relative ${!isLogin ? 'text-white drop-shadow-[0_0_5px_rgba(255,255,255,0.5)]' : 'text-gray-500 hover:text-gray-300'}`}
          >
            Registrarse
            {!isLogin && <div className="absolute -bottom-[17px] left-0 w-full h-[2px] bg-white shadow-[0_0_10px_rgba(255,255,255,0.8)]"></div>}
          </button>
        </div>

        <form onSubmit={handleSubmit} className="liquid-form flex flex-col gap-4 sm:gap-6">
          
          {errorMsg && (
            <div className={`text-[9px] tracking-[0.2em] uppercase text-center mb-2 px-4 py-2 border ${errorMsg.includes('exitoso') ? 'text-[#a8b8d0] border-[#a8b8d0]/30 bg-[#a8b8d0]/10' : 'text-red-400 border-red-500/30 bg-red-500/10'}`}>
              {errorMsg}
            </div>
          )}

          <div className="relative">
            <input 
              type="email" 
              placeholder="USUARIO O EMAIL"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full text-white placeholder-gray-600 text-[9px] sm:text-[10px] tracking-[0.15em] sm:tracking-[0.3em] uppercase px-5 sm:px-8 py-4 sm:py-5 outline-none border-0 transition-colors"
              style={hexagonClipPath}
            />
          </div>

          <div className="relative">
            <input 
              type="password" 
              placeholder="CONTRASEÑA"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full text-white placeholder-gray-600 text-[9px] sm:text-[10px] tracking-[0.15em] sm:tracking-[0.3em] uppercase px-5 sm:px-8 py-4 sm:py-5 outline-none border-0 transition-colors"
              style={hexagonClipPath}
            />
          </div>

          <button 
            type="submit"
            disabled={loading}
            className="w-full bg-[#d4d4d4] hover:bg-[#e5e5e5] text-[#0a0a0a] text-[9px] sm:text-[10px] font-bold tracking-[0.18em] sm:tracking-[0.4em] uppercase py-4 sm:py-5 mt-3 sm:mt-4 transition-all duration-300 border-none outline-none cursor-pointer disabled:opacity-50 shadow-[0_0_20px_rgba(255,255,255,0.2)] hover:shadow-[0_0_30px_rgba(255,255,255,0.5)]"
            style={hexagonClipPath}
          >
            {loading ? 'Procesando Cristal...' : (isLogin ? 'Acceder al Atelier' : 'Forjar Nueva Cuenta')}
          </button>
        </form>

        <div className="relative my-6 sm:my-10 flex items-center justify-center">
          <div className="h-px flex-1 bg-gradient-to-r from-transparent to-white/20"></div>
          <span className="px-2 sm:px-3 text-[8px] tracking-[0.15em] sm:tracking-[0.3em] text-gray-500 uppercase">O Acceder Con</span>
          <div className="h-px flex-1 bg-gradient-to-l from-transparent to-white/20"></div>
        </div>

        <div className="flex flex-col gap-3">
          <button 
            type="button"
            onClick={handleGoogleLogin}
            className="flex w-full items-center justify-center gap-2 sm:gap-3 bg-[#2a2a2a] py-4 sm:py-5 text-[9px] sm:text-[10px] font-bold uppercase tracking-[0.12em] sm:tracking-[0.3em] text-[#e5e5e5] transition-colors hover:bg-[#383838] outline-none cursor-pointer border-none shadow-none"
            style={hexagonClipPath}
          >
          <svg viewBox="0 0 24 24" width="16" height="16" xmlns="http://www.w3.org/2000/svg">
            <g transform="matrix(1, 0, 0, 1, 27.009001, -39.238998)">
              <path fill="#ffffff" d="M -3.264 51.509 C -3.264 50.719 -3.334 49.969 -3.454 49.239 L -14.754 49.239 L -14.754 53.749 L -8.284 53.749 C -8.574 55.229 -9.424 56.479 -10.684 57.329 L -10.684 60.329 L -6.824 60.329 C -4.564 58.239 -3.264 55.159 -3.264 51.509 Z"/>
              <path fill="#cccccc" d="M -14.754 63.239 C -11.514 63.239 -8.804 62.159 -6.824 60.329 L -10.684 57.329 C -11.764 58.049 -13.134 58.489 -14.754 58.489 C -17.884 58.489 -20.534 56.379 -21.484 53.529 L -25.464 53.529 L -25.464 56.619 C -23.494 60.539 -19.444 63.239 -14.754 63.239 Z"/>
              <path fill="#999999" d="M -21.484 53.529 C -21.734 52.809 -21.864 52.039 -21.864 51.239 C -21.864 50.439 -21.724 49.669 -21.484 48.949 L -21.484 45.859 L -25.464 45.859 C -26.284 47.479 -26.754 49.299 -26.754 51.239 C -26.754 53.179 -26.284 54.999 -25.464 56.619 L -21.484 53.529 Z"/>
              <path fill="#eeeeee" d="M -14.754 43.989 C -12.984 43.989 -11.404 44.599 -10.154 45.789 L -6.734 42.369 C -8.804 40.429 -11.514 39.239 -14.754 39.239 C -19.444 39.239 -23.494 41.939 -25.464 45.859 L -21.484 48.949 C -20.534 46.099 -17.884 43.989 -14.754 43.989 Z"/>
            </g>
          </svg>
            Sincronizar Vía Google
          </button>

          <button
            type="button"
            onClick={continueAsGuest}
            className="w-full border-none bg-[#2a2a2a] py-4 sm:py-5 text-[9px] sm:text-[10px] font-bold uppercase tracking-[0.12em] sm:tracking-[0.3em] text-[#e5e5e5] transition-colors hover:bg-[#383838] outline-none cursor-pointer shadow-none"
            style={hexagonClipPath}
          >
            Continuar como invitado
          </button>
        </div>

      </div>
    </div>
  );
}