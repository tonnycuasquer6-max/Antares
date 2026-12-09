export default function Footer() {
  return (
    <footer className="screen-only bg-transparent py-8 md:py-12 text-center text-gray-600 text-[10px] sm:text-xs md:text-sm tracking-[0.12em] sm:tracking-[0.28em] md:tracking-[0.5em] uppercase border-none mt-auto px-3 sm:px-4 w-full z-10 relative">
      &copy; {new Date().getFullYear()} ANTARES. Elegancia Atemporal.
    </footer>
  );
}