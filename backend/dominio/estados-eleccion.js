/**
 * STATE — estados del ciclo de vida de una elección.
 *
 *   BORRADOR → CONFIGURADA → EN_CURSO → CERRADA → EN_ESCRUTINIO → PUBLICADA → ARCHIVADA
 *   (CANCELADA desde BORRADOR, CONFIGURADA, EN_CURSO o CERRADA; luego solo ARCHIVADA)
 *
 * Cada estado concreto decide, para su fase:
 *  - qué transiciones admite y a qué estado conduce cada una (siguiente());
 *  - qué operaciones ofrece según los roles de la persona en la elección (operaciones());
 *  - sus propiedades: si es editable, si recibe votos, si es visible al público, si tiene
 *    resultados, si admite cambios de personal y cómo reacciona a una modificación de la
 *    configuración (alModificarConfiguracion()).
 *
 * El contexto que usa estos estados es CicloVidaEleccion (ciclo-vida-eleccion.js).
 * El grafo de transiciones también está en la base (tabla transiciones + trigger
 * elecciones_transicion) como defensa en profundidad; una prueba exige que coincidan.
 *
 * Los estados no guardan datos propios (la elección es el contexto), por eso existe una
 * sola instancia de cada uno, que se obtiene con estadoDe(clave).
 */
const { HttpError } = require('../http-utils');

const EDICION = Object.freeze(['editarConfiguracion', 'editarEstructura', 'editarCandidatos', 'editarPadron']);
const RESULTADOS = Object.freeze(['consultarResultados', 'generarReporte']);

/** State: comportamiento por defecto (el más restrictivo). Cada estado concreto redefine lo suyo. */
class EstadoEleccion {
  constructor(clave, nombre) {
    this.clave = clave;   // valor guardado en elecciones.estado
    this.nombre = nombre; // texto para mensajes («en curso», «publicada»...)
    Object.freeze(this);
  }

  /** Transiciones que admite: operación → clave del estado destino. */
  transiciones() { return {}; }

  /** Operaciones del ciclo de vida que ofrece este estado a quien tiene estos roles. */
  operaciones(_roles, _eleccion) { return []; }

  /** ¿Se pueden modificar configuración, estructura, candidatos y padrón? */
  esEditable() { return false; }

  /** ¿Se reciben votos y se cierran mesas? */
  recibeVotos() { return false; }

  /** ¿Aparece en el listado público de elecciones? */
  enListadoPublico() { return false; }

  /** ¿Su ficha es pública? (las elecciones en preparación no existen para el público) */
  visibleAlPublico() { return true; }

  /** ¿Es una fase en la que existen resultados (escrutinio ya realizado)? */
  faseConResultados() { return false; }

  /** ¿Los resultados son públicos? */
  resultadosPublicos() { return false; }

  /** ¿Se puede asignar o retirar personal? (con la elección iniciada, como excepción con justificación) */
  admitePersonal() { return true; }

  /**
   * Reacción del estado a una modificación de la configuración: la operación de
   * transición que debe aplicarse (o null si no cambia nada).
   */
  alModificarConfiguracion() { return null; }

  /** Estado al que conduce la operación; si este estado no la admite, la rechaza. */
  siguiente(operacion) {
    const destino = this.transiciones()[operacion];
    if (!destino) {
      throw new HttpError(409, `Una elección ${this.nombre} no admite la operación «${operacion}»`, 'TRANSICION_NO_PERMITIDA');
    }
    return estadoDe(destino);
  }

  admite(operacion) { return Boolean(this.transiciones()[operacion]); }
}

class EstadoBorrador extends EstadoEleccion {
  constructor() { super('BORRADOR', 'en borrador'); }
  transiciones() { return { configurar: 'CONFIGURADA', cancelar: 'CANCELADA' }; }
  operaciones(r) { return r.admin ? [...EDICION, 'marcarConfigurada', 'cancelar'] : []; }
  esEditable() { return true; }
  visibleAlPublico() { return false; }
}

class EstadoConfigurada extends EstadoEleccion {
  constructor() { super('CONFIGURADA', 'configurada'); }
  transiciones() { return { volverABorrador: 'BORRADOR', iniciar: 'EN_CURSO', cancelar: 'CANCELADA' }; }
  operaciones(r) { return r.admin ? [...EDICION, 'volverABorrador', 'iniciar', 'cancelar'] : []; }
  esEditable() { return true; }
  visibleAlPublico() { return false; }
  // La revisión que la dejó lista ya no describe lo que hay: vuelve a borrador
  alModificarConfiguracion() { return 'volverABorrador'; }
}

class EstadoEnCurso extends EstadoEleccion {
  constructor() { super('EN_CURSO', 'en curso'); }
  transiciones() { return { cerrar: 'CERRADA', cancelar: 'CANCELADA' }; }
  operaciones(r) {
    const ops = [];
    if (r.jurado) ops.push('votarPresencial');
    if (r.admin || r.jurado) ops.push('cerrarMesa');
    if (r.admin) ops.push('cerrarEleccion', 'inhabilitarVotante', 'cancelar');
    return ops;
  }
  recibeVotos() { return true; }
  enListadoPublico() { return true; }
}

class EstadoCerrada extends EstadoEleccion {
  constructor() { super('CERRADA', 'cerrada'); }
  transiciones() { return { escrutar: 'EN_ESCRUTINIO', cancelar: 'CANCELADA' }; }
  operaciones(r) {
    const ops = [];
    if (r.admin || r.auditor) ops.push('iniciarEscrutinio');
    if (r.admin) ops.push('cancelar');
    return ops;
  }
  enListadoPublico() { return true; }
}

class EstadoEnEscrutinio extends EstadoEleccion {
  constructor() { super('EN_ESCRUTINIO', 'en escrutinio'); }
  transiciones() { return { publicar: 'PUBLICADA' }; }
  operaciones(r) {
    const ops = r.admin || r.auditor ? [...RESULTADOS] : [];
    if (r.admin) ops.push('publicar');
    return ops;
  }
  enListadoPublico() { return true; }
  faseConResultados() { return true; }
}

class EstadoPublicada extends EstadoEleccion {
  constructor() { super('PUBLICADA', 'publicada'); }
  transiciones() { return { archivar: 'ARCHIVADA' }; }
  operaciones(r) {
    const ops = r.admin || r.auditor ? [...RESULTADOS] : [];
    if (r.admin) ops.push('notificarResultados', 'archivar');
    return ops;
  }
  enListadoPublico() { return true; }
  faseConResultados() { return true; }
  resultadosPublicos() { return true; }
}

class EstadoArchivada extends EstadoEleccion {
  constructor() { super('ARCHIVADA', 'archivada'); }
  // Estado final: no admite transiciones
  operaciones(r, eleccion) {
    // Una elección archivada después de publicarse conserva su escrutinio; una cancelada no lo tiene
    return (r.admin || r.auditor) && eleccion?.escrutinio ? [...RESULTADOS] : [];
  }
  faseConResultados() { return true; }
  resultadosPublicos() { return true; }
  admitePersonal() { return false; }
}

class EstadoCancelada extends EstadoEleccion {
  constructor() { super('CANCELADA', 'cancelada'); }
  transiciones() { return { archivar: 'ARCHIVADA' }; }
  operaciones(r) { return r.admin ? ['archivar'] : []; }
}

const INSTANCIAS = new Map([
  new EstadoBorrador(), new EstadoConfigurada(), new EstadoEnCurso(), new EstadoCerrada(),
  new EstadoEnEscrutinio(), new EstadoPublicada(), new EstadoArchivada(), new EstadoCancelada(),
].map((e) => [e.clave, e]));

/** Estado concreto de una clave guardada en la base. Una clave desconocida es un error de integridad. */
function estadoDe(clave) {
  const estado = INSTANCIAS.get(clave);
  if (!estado) throw new Error(`Estado de elección desconocido: ${clave}`);
  return estado;
}

const ESTADOS = Object.freeze([...INSTANCIAS.keys()]);

module.exports = {
  EstadoEleccion, EstadoBorrador, EstadoConfigurada, EstadoEnCurso, EstadoCerrada,
  EstadoEnEscrutinio, EstadoPublicada, EstadoArchivada, EstadoCancelada,
  estadoDe, ESTADOS,
};
