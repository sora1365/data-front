import { CopyCheck, FileDown, FileText, Import, Settings, User, Users } from "lucide-react";
import { CanAccess, useTranslate, useUserMenu } from "ra-core";
import { Link, matchPath, useLocation } from "react-router";
import { RefreshButton } from "@/components/admin/refresh-button";
import { ThemeModeToggle } from "@/components/admin/theme-mode-toggle";
import { UserMenu } from "@/components/admin/user-menu";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";

import { useConfigurationContext } from "../root/ConfigurationContext";
import { ImportPage } from "../misc/ImportPage";
import { DuplicadosPage } from "../duplicados/DuplicadosPage";
import { ExportacionPage } from "../exportacion/ExportacionPage";
import { ChangelogPage } from "../misc/ChangelogPage";
import { GlobalSearchButton } from "../search/GlobalSearchButton";
import { Avisos } from "../automatizaciones/Avisos";

const Header = () => {
  const { darkModeLogo, lightModeLogo, title } = useConfigurationContext();
  const location = useLocation();
  const translate = useTranslate();

  let currentPath: string | boolean = "/";
  if (matchPath("/", location.pathname)) {
    currentPath = "/";
  } else if (matchPath("/contacts/*", location.pathname)) {
    currentPath = "/contacts";
  } else if (matchPath("/companies/*", location.pathname)) {
    currentPath = "/companies";
  } else if (matchPath("/deals/*", location.pathname)) {
    currentPath = "/deals";
  } else {
    currentPath = false;
  }

  return (
    <>
      <nav className="grow">
        <header className="bg-secondary">
          <div className="px-4">
            <div className="flex justify-between items-center flex-1">
              <Link
                to="/"
                className="flex shrink-0 items-center gap-2 text-secondary-foreground no-underline"
              >
                <img
                  className="[.light_&]:hidden h-6"
                  src={darkModeLogo}
                  alt={title}
                />
                <img
                  className="[.dark_&]:hidden h-6"
                  src={lightModeLogo}
                  alt={title}
                />
                <h1 className="text-xl font-semibold">{title}</h1>
              </Link>
              {/* Con las pestañas propias del CRM (Leads, WhatsApp, Agenda,
                  Campañas) la fila ya no cabe en una pantalla de portátil, y
                  sin esto la que se desplazaba en horizontal era la página
                  entera. Así sólo se desplazan las pestañas. */}
              <div className="min-w-0 overflow-x-auto [scrollbar-width:thin]">
                <nav className="flex">
                  <NavigationTab
                    label={translate("ra.page.dashboard")}
                    to="/"
                    isActive={currentPath === "/"}
                  />
                  <NavigationTab
                    label={translate("resources.contacts.name", {
                      smart_count: 2,
                    })}
                    to="/contacts"
                    isActive={currentPath === "/contacts"}
                  />
                  <NavigationTab
                    label={translate("resources.companies.name", {
                      smart_count: 2,
                    })}
                    to="/companies"
                    isActive={currentPath === "/companies"}
                  />
                  <NavigationTab
                    label={translate("resources.deals.name", {
                      smart_count: 2,
                    })}
                    to="/deals"
                    isActive={currentPath === "/deals"}
                  />
                  {/* WhatsApp no es un recurso de react-admin —es una bandeja,
                      no una lista con ficha y formulario—, así que su entrada
                      va a mano en vez de salir del `<Resource>`. */}
                  <NavigationTab
                    label="Leads"
                    to="/leads"
                    isActive={currentPath === "/leads"}
                  />
                  <NavigationTab
                    label="Pauta"
                    to="/pauta"
                    isActive={currentPath === "/pauta"}
                  />
                  <NavigationTab
                    label="WhatsApp"
                    to="/whatsapp"
                    isActive={currentPath === "/whatsapp"}
                  />
                  <NavigationTab
                    label="Agenda"
                    to="/agenda"
                    isActive={currentPath === "/agenda"}
                  />
                  <NavigationTab
                    label="Campañas"
                    to="/campanias"
                    isActive={currentPath === "/campanias"}
                  />
                  <NavigationTab
                    label="Seguimiento"
                    to="/seguimiento"
                    isActive={currentPath === "/seguimiento"}
                  />
                  <NavigationTab
                    label="Precios"
                    to="/precios"
                    isActive={currentPath === "/precios"}
                  />
                  <NavigationTab
                    label="Propuestas"
                    to="/propuestas"
                    isActive={currentPath === "/propuestas"}
                  />
                  <NavigationTab
                    label="Listas"
                    to="/listas"
                    isActive={currentPath === "/listas"}
                  />
                  <NavigationTab
                    label="Postventa"
                    to="/postventa"
                    isActive={currentPath === "/postventa"}
                  />
                  <NavigationTab
                    label="Soporte"
                    to="/tickets"
                    isActive={currentPath === "/tickets"}
                  />
                  <NavigationTab
                    label="Tableros"
                    to="/tableros"
                    isActive={currentPath === "/tableros"}
                  />
                  <NavigationTab
                    label="Automatizaciones"
                    to="/automatizaciones"
                    isActive={currentPath === "/automatizaciones"}
                  />
                </nav>
              </div>
              <div className="flex items-center">
                <Avisos />
                <GlobalSearchButton />
                <ThemeModeToggle />
                <RefreshButton />
                <UserMenu>
                  <ProfileMenu />
                  <CanAccess resource="sales" action="list">
                    <UsersMenu />
                  </CanAccess>
                  <CanAccess resource="configuration" action="edit">
                    <SettingsMenu />
                  </CanAccess>
                  <ImportFromJsonMenuItem />
                  <DuplicadosMenuItem />
                  <ExportarMenuItem />
                  <ChangelogMenuItem />
                </UserMenu>
              </div>
            </div>
          </div>
        </header>
      </nav>
    </>
  );
};

const NavigationTab = ({
  label,
  to,
  isActive,
}: {
  label: string;
  to: string;
  isActive: boolean;
}) => (
  <Link
    to={to}
    className={`px-6 py-3 text-sm font-medium transition-colors border-b-2 ${
      isActive
        ? "text-secondary-foreground border-secondary-foreground"
        : "text-secondary-foreground/70 border-transparent hover:text-secondary-foreground/80"
    }`}
  >
    {label}
  </Link>
);

const UsersMenu = () => {
  const translate = useTranslate();
  const userMenuContext = useUserMenu();
  if (!userMenuContext) {
    throw new Error("<UsersMenu> must be used inside <UserMenu?");
  }
  return (
    <DropdownMenuItem asChild onClick={userMenuContext.onClose}>
      <Link to="/sales" className="flex items-center gap-2">
        <Users />
        {translate("resources.sales.name", { smart_count: 2 })}
      </Link>
    </DropdownMenuItem>
  );
};

const ProfileMenu = () => {
  const translate = useTranslate();
  const userMenuContext = useUserMenu();
  if (!userMenuContext) {
    throw new Error("<ProfileMenu> must be used inside <UserMenu?");
  }
  return (
    <DropdownMenuItem asChild onClick={userMenuContext.onClose}>
      <Link to="/profile" className="flex items-center gap-2">
        <User />
        {translate("crm.profile.title")}
      </Link>
    </DropdownMenuItem>
  );
};

const SettingsMenu = () => {
  const translate = useTranslate();
  const userMenuContext = useUserMenu();
  if (!userMenuContext) {
    throw new Error("<SettingsMenu> must be used inside <UserMenu>");
  }
  return (
    <DropdownMenuItem asChild onClick={userMenuContext.onClose}>
      <Link to="/settings" className="flex items-center gap-2">
        <Settings />
        {translate("crm.settings.title")}
      </Link>
    </DropdownMenuItem>
  );
};

const ImportFromJsonMenuItem = () => {
  const translate = useTranslate();
  const userMenuContext = useUserMenu();
  if (!userMenuContext) {
    throw new Error("<ImportFromJsonMenuItem> must be used inside <UserMenu>");
  }
  return (
    <DropdownMenuItem asChild onClick={userMenuContext.onClose}>
      <Link to={ImportPage.path} className="flex items-center gap-2">
        <Import />
        {translate("crm.header.import_data")}
      </Link>
    </DropdownMenuItem>
  );
};

/**
 * En el menú y no en la barra: es mantenimiento de datos, como importar, y se
 * revisa de vez en cuando —sobre todo después de una importación—, no a diario.
 */
const DuplicadosMenuItem = () => {
  const userMenuContext = useUserMenu();
  if (!userMenuContext) {
    throw new Error("<DuplicadosMenuItem> must be used inside <UserMenu>");
  }
  return (
    <DropdownMenuItem asChild onClick={userMenuContext.onClose}>
      <Link to={DuplicadosPage.path} className="flex items-center gap-2">
        <CopyCheck />
        Duplicados
      </Link>
    </DropdownMenuItem>
  );
};

const ExportarMenuItem = () => {
  const userMenuContext = useUserMenu();
  if (!userMenuContext) {
    throw new Error("<ExportarMenuItem> must be used inside <UserMenu>");
  }
  return (
    <DropdownMenuItem asChild onClick={userMenuContext.onClose}>
      <Link to={ExportacionPage.path} className="flex items-center gap-2">
        <FileDown />
        Exportar datos
      </Link>
    </DropdownMenuItem>
  );
};

const ChangelogMenuItem = () => {
  const translate = useTranslate();
  const userMenuContext = useUserMenu();
  if (!userMenuContext) {
    throw new Error("<ChangelogMenuItem> must be used inside <UserMenu>");
  }
  return (
    <DropdownMenuItem asChild onClick={userMenuContext.onClose}>
      <Link to={ChangelogPage.path} className="flex items-center gap-2">
        <FileText />
        {translate("crm.changelog.title")}
      </Link>
    </DropdownMenuItem>
  );
};
export default Header;
