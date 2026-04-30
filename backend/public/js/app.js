// public/js/app.js

const form = document.getElementById('turno-form');
const alertaRed = document.getElementById('red-alerta');
const btnSubmit = document.getElementById('btn-submit');

/* ============================
   🔌 VERIFICAR BACKEND / RED
============================ */
async function backendDisponible() {
    try {
        const res = await fetch('/api/ping', { method: 'GET' });
        return res.ok;
    } catch {
        return false;
    }
}

async function verificarRed() {
    const ok = await backendDisponible();

    if (!ok) {
        alertaRed.style.display = 'block';
        btnSubmit.disabled = true;
        btnSubmit.style.background = '#aaa';
    } else {
        alertaRed.style.display = 'none';
        btnSubmit.disabled = false;
        btnSubmit.style.background = '';
    }

    return ok;
}

// Se ejecuta apenas carga la página (initState)
document.addEventListener('DOMContentLoaded', verificarRed);

/* ============================
   📤 ENVIAR TURNO
============================ */
form.addEventListener('submit', async (event) => {
    event.preventDefault();

    const redOk = await verificarRed();
    if (!redOk) {
        alert('🚫 RED INCORRECTA\nConéctese a la red autorizada de la clínica.');
        return;
    }

    const nombre = document.getElementById('nombre').value.trim();
    const cedula = document.getElementById('cedula').value.trim();
    const estudio = document.getElementById('estudio').value;
    const financiamiento = document.getElementById('financiamiento').value;
    const preferencial = document.getElementById('preferencial').value;

    if (!nombre || !cedula) {
        alert('⚠️ Todos los campos son obligatorios');
        return;
    }

    try {
        const response = await fetch('/api/solicitar-turno', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                nombre,
                cedula,
                estudio,
                financiamiento,
                preferencial
            })
        });

        const data = await response.json();

        if (!response.ok) {
            alert('⚠️ ' + (data.message || 'Error al solicitar turno'));
            return;
        }

        alert('✅ ' + data.message);
        form.reset();

    } catch (error) {
        console.error(error);
        alert('❌ Error inesperado del servidor');
    }
});
