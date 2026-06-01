// i18n — fr / es / en
const TRANSLATIONS = {
  fr: {
    login_title: "Connexion", username: "Nom d'utilisateur", password: "Mot de passe",
    connect: "Se connecter", credits: "crédit(s)", logout: "Déconnexion",
    activate: "Activer un device", resellers: "Revendeurs", devices: "Devices",
    dns_servers: "Serveurs DNS", logs: "Logs", stats: "Statistiques",
    trial: "Essai gratuit", license: "Type de licence", expires: "Expire le",
    add: "Ajouter", delete: "Supprimer", edit: "Modifier", save: "Enregistrer",
    required_fields: "Champs requis", select_dns: "Sélectionner au moins 1 DNS",
    confirm_delete: "Confirmer la suppression ?", success_activated: "Device activé avec succès"
  },
  es: {
    login_title: "Iniciar sesión", username: "Usuario", password: "Contraseña",
    connect: "Conectar", credits: "crédito(s)", logout: "Cerrar sesión",
    activate: "Activar dispositivo", resellers: "Revendedores", devices: "Dispositivos",
    dns_servers: "Servidores DNS", logs: "Registros", stats: "Estadísticas",
    trial: "Prueba gratuita", license: "Tipo de licencia", expires: "Vence el",
    add: "Agregar", delete: "Eliminar", edit: "Editar", save: "Guardar",
    required_fields: "Campos requeridos", select_dns: "Seleccionar al menos 1 DNS",
    confirm_delete: "¿Confirmar eliminación?", success_activated: "Dispositivo activado con éxito"
  },
  en: {
    login_title: "Login", username: "Username", password: "Password",
    connect: "Sign in", credits: "credit(s)", logout: "Logout",
    activate: "Activate device", resellers: "Resellers", devices: "Devices",
    dns_servers: "DNS Servers", logs: "Logs", stats: "Statistics",
    trial: "Free trial", license: "License type", expires: "Expires",
    add: "Add", delete: "Delete", edit: "Edit", save: "Save",
    required_fields: "Required fields", select_dns: "Select at least 1 DNS",
    confirm_delete: "Confirm deletion?", success_activated: "Device activated successfully"
  }
};
const _lang = (navigator.language || 'fr').slice(0,2);
const t = k => (TRANSLATIONS[_lang] || TRANSLATIONS['fr'])[k] || k;
