import Link from 'next/link';
import { Leaf, Phone, Truck, Wrench } from 'lucide-react';
import { SalesChatWidget } from '@/components/landing/sales-chat-widget';

// Public landing page for Agrimaster SRL. Not auth-gated — visitors land
// here first, chat with the sales bot, and existing teammates click
// through to /login. Root used to hard-redirect to /dashboard; that
// made the app unreachable for anyone who isn't already a teammate.
export default function HomePage() {
  return (
    <main className="bg-background min-h-full">
      <header className="flex items-center justify-between px-6 py-5 sm:px-10">
        <div className="flex items-center gap-2">
          <div className="bg-primary text-primary-foreground flex h-9 w-9 items-center justify-center rounded-lg">
            <Leaf className="h-5 w-5" />
          </div>
          <span className="text-foreground text-lg font-semibold">
            Agrimaster
          </span>
        </div>
        <Link
          href="/login"
          className="text-muted-foreground hover:text-foreground text-sm font-medium"
        >
          Ingresar
        </Link>
      </header>

      <section className="mx-auto max-w-3xl px-6 pt-10 pb-24 text-center sm:pt-20">
        <h1 className="text-foreground text-3xl font-bold tracking-tight sm:text-5xl">
          Maquinaria, insumos y repuestos para tu campo
        </h1>
        <p className="text-muted-foreground mx-auto mt-4 max-w-xl text-base sm:text-lg">
          Contale a nuestro equipo qué necesitás por el chat y te cotizamos al
          toque — sin vueltas.
        </p>

        <div className="mx-auto mt-12 grid max-w-2xl grid-cols-1 gap-4 text-left sm:grid-cols-3">
          <div className="border-border bg-card rounded-xl border p-5">
            <Truck className="text-primary h-5 w-5" />
            <p className="text-foreground mt-3 text-sm font-semibold">
              Maquinaria
            </p>
            <p className="text-muted-foreground mt-1 text-sm">
              Tractores, sembradoras, fumigadoras y cosechadoras.
            </p>
          </div>
          <div className="border-border bg-card rounded-xl border p-5">
            <Leaf className="text-primary h-5 w-5" />
            <p className="text-foreground mt-3 text-sm font-semibold">
              Insumos
            </p>
            <p className="text-muted-foreground mt-1 text-sm">
              Fertilizantes, agroquímicos y semillas certificadas.
            </p>
          </div>
          <div className="border-border bg-card rounded-xl border p-5">
            <Wrench className="text-primary h-5 w-5" />
            <p className="text-foreground mt-3 text-sm font-semibold">
              Repuestos y taller
            </p>
            <p className="text-muted-foreground mt-1 text-sm">
              Soporte técnico y repuestos para tu equipo.
            </p>
          </div>
        </div>

        <p className="text-muted-foreground mt-12 flex items-center justify-center gap-2 text-sm">
          <Phone className="h-4 w-4" />
          ¿Preferís hablar directo? Usá el chat de abajo a la derecha.
        </p>
      </section>

      <SalesChatWidget />
    </main>
  );
}
