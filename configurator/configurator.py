import tkinter as tk
from tkinter import ttk, messagebox
import uuid
import json
import os
import requests
#pyinstaller --onefile configurator.py

# ---------------- CONFIG ----------------
BACKEND_IP = "192.168.80.80"   
BACKEND_PORT = 3000
BACKEND_URL = f"http://{BACKEND_IP}:{BACKEND_PORT}/api/registrar-equipo"


# ---------------- FUNCIONES ----------------

def obtener_mac():
    """Obtiene la dirección MAC del equipo"""
    mac = ':'.join(['{:02x}'.format((uuid.getnode() >> ele) & 0xff)
                    for ele in range(0, 8 * 6, 8)][::-1])
    return mac

def on_rol_change(event=None):
    rol = rol_var.get()
    if rol.lower() == "admin":
        modulo_var.set("ADMIN")
        modulo_combo.config(state="disabled")
    else:
        modulo_var.set("")
        modulo_combo.config(state="readonly")


def registrar_equipo(mac, rol, modulo):
    """Envía la información al backend"""
    try:
        payload = {"mac_address": mac, "rol": rol, "modulo": modulo}
        r = requests.post(BACKEND_URL, json=payload, timeout=5)
        if r.status_code == 200:
            return True, "✅ Equipo registrado correctamente."
        else:
            return False, f"⚠️ Error del servidor: {r.text}"
    except Exception as e:
        return False, f"❌ Error al conectar con el backend: {e}"


def guardar_configuracion(rol, modulo):
    """Guarda la configuración (MAC + rol + módulo) en JSON y registra en el backend"""
    mac = obtener_mac()

    config = {
        "mac_address": mac,
        "rol": rol.lower(),
        "modulo": modulo.upper()
    }

    # Guardar configuración local (para backend)
    ruta_local = os.path.join(os.path.expanduser("~"), "turnero_config.json")
    with open(ruta_local, "w") as f:
        json.dump(config, f, indent=4)

    # Guardar configuración frontend
    frontend_config = {
        "server_ip": BACKEND_IP,
        "server_port": BACKEND_PORT,
        "mac_address": mac,
        "rol": rol.lower(),
        "modulo": modulo.upper()
    }

    ruta_frontend = r"C:\Program Files\Imagenologia\flutter_frontend\config.json"
    try:
        os.makedirs(os.path.dirname(ruta_frontend), exist_ok=True)
        with open(ruta_frontend, "w") as f:
            json.dump(frontend_config, f, indent=4)
    except Exception as e:
        messagebox.showwarning("Advertencia", f"No se pudo crear config.json del frontend:\n{e}")

    ok, msg = registrar_equipo(mac, rol.lower(), modulo.upper())
    if ok:
        messagebox.showinfo("Éxito", msg)
    else:
        messagebox.showerror("Error", msg)


# ---------------- INTERFAZ ----------------

def instalar():
    rol = rol_var.get()
    modulo = modulo_var.get()

    if not rol:
        messagebox.showwarning("Falta seleccionar", "Seleccione el rol del equipo.")
        return
    if rol.lower() != "admin" and not modulo:
        messagebox.showwarning("Falta seleccionar", "Seleccione un módulo (A, B, C o D).")
        return


    guardar_configuracion(rol, modulo)

# ---------------- VENTANA ----------------

ventana = tk.Tk()
ventana.title("Configurador de Instalación")
ventana.geometry("480x420")
ventana.resizable(False, False)
ventana.configure(bg="#f2f6fc")

frame = tk.Frame(ventana, bg="white", bd=2, relief="groove")
frame.pack(padx=20, pady=20, fill="both", expand=True)

titulo = tk.Label(frame, text="Configurador de Instalación", font=("Segoe UI", 16, "bold"), bg="white")
titulo.pack(pady=(20, 25))

# ---- Selección de Rol ----
rol_var = tk.StringVar()
tk.Label(frame, text="Seleccione el tipo de instalación:", bg="white").pack(anchor="w", padx=20)
rol_combo = ttk.Combobox(
    frame,
    textvariable=rol_var,
    state="readonly",
    values=["Recepcionista", "Radiografía", "Mamografía", "Ecografía", "Osteodensitometría", "Admin" , "serviciosmultiples"]
)
rol_combo.pack(fill="x", padx=20, pady=8)
rol_combo.bind("<<ComboboxSelected>>", on_rol_change)

# ---- Selección de Módulo (A–D) ----
modulo_var = tk.StringVar()
tk.Label(frame, text="Seleccione el módulo:", bg="white").pack(anchor="w", padx=20)
modulo_combo = ttk.Combobox(
    frame,
    textvariable=modulo_var,
    state="readonly",
    values=["A", "B", "C", "D"]
)
modulo_combo.pack(fill="x", padx=20, pady=8)

# ---- Botón Instalar ----
btn_instalar = tk.Button(frame, text="Instalar", bg="#0078d7", fg="white",
                         font=("Segoe UI", 12, "bold"), command=instalar)
btn_instalar.pack(pady=30, ipadx=10, ipady=6)

ventana.mainloop()


