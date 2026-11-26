"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import LoaderKine from "@/components/LoaderKine";

// Riesgo de abandono ahora vive en Inasistencias, pestaña "En riesgo".
// Esta ruta queda solo para que los enlaces y favoritos antiguos sigan llegando.
export default function RiesgoAbandonoRedireccion() {
  const router = useRouter();
  useEffect(() => {
    router.replace("/inasistencias?vista=riesgo");
  }, [router]);
  return <LoaderKine retrasoMs={0} />;
}
