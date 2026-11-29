import { Navigate, Route, Routes } from "react-router-dom";
import { AuthProvider } from "./auth/AuthContext";
import { ProtectedRoute, RequierePermiso } from "./auth/ProtectedRoute";
import { Layout } from "./components/Layout";
import { ClientsPage } from "./pages/ClientsPage";
import { ConfiguracionPage } from "./pages/configuracion/ConfiguracionPage";
import { TiendaPage } from "./pages/tienda/TiendaPage";
import { DashboardPage } from "./pages/DashboardPage";
import { HelpPage } from "./pages/HelpPage";
import { InventoryPage } from "./pages/inventory/InventoryPage";
import { LoginPage } from "./pages/LoginPage";
import { NotificationsPage } from "./pages/NotificationsPage";
import { OrdersPage } from "./pages/orders/OrdersPage";
import { PendingProductsPage } from "./pages/PendingProductsPage";
import { PosPage } from "./pages/pos/PosPage";
import { ReservationsPage } from "./pages/reservations/ReservationsPage";
import { MenusPage } from "./pages/menus/MenusPage";
import { MesasPage } from "./pages/mesas/MesasPage";
import { CocinaPage } from "./pages/cocina/CocinaPage";
import { Inicio } from "./pages/cocina/Inicio";
import { DeliveryPage } from "./pages/delivery/DeliveryPage";
import PlanoPage from "./pages/plano/PlanoPage";
import { ProductsPage } from "./pages/products/ProductsPage";
import { ProfilePage } from "./pages/ProfilePage";
import { SettingsPage } from "./pages/SettingsPage";
import { UsersPage } from "./pages/UsersPage";

export default function App() {
  return (
    <AuthProvider>
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        {/* La cocina va a pantalla completa, fuera del armazón con barra lateral:
            es una tablet en la pared. */}
        <Route
          path="/cocina"
          element={
            <ProtectedRoute>
              <RequierePermiso permiso="preparacion.view_comanda">
                <CocinaPage />
              </RequierePermiso>
            </ProtectedRoute>
          }
        />
        <Route
          element={
            <ProtectedRoute>
              <Layout />
            </ProtectedRoute>
          }
        >
          <Route path="/" element={<Inicio><DashboardPage /></Inicio>} />
          <Route
            path="/productos"
            element={
              <RequierePermiso permiso="catalog.view_producto">
                <ProductsPage />
              </RequierePermiso>
            }
          />
          <Route
            path="/inventario"
            element={
              <RequierePermiso permiso="inventory.view_existencia">
                <InventoryPage />
              </RequierePermiso>
            }
          />
          <Route
            path="/caja"
            element={
              <RequierePermiso permiso="pos.add_venta">
                <PosPage />
              </RequierePermiso>
            }
          />
          <Route
            path="/menus"
            element={
              <RequierePermiso permiso="menus.view_menu">
                <MenusPage />
              </RequierePermiso>
            }
          />
          <Route
            path="/mesas"
            element={
              <RequierePermiso permiso="servicio_qr.view_sesionmesa">
                <MesasPage />
              </RequierePermiso>
            }
          />
          <Route
            path="/reservas"
            element={
              <RequierePermiso permiso="reservations.view_reserva">
                <ReservationsPage />
              </RequierePermiso>
            }
          />
          <Route
            path="/domicilios"
            element={
              <RequierePermiso permiso="delivery.view_envio">
                <DeliveryPage />
              </RequierePermiso>
            }
          />
          <Route
            path="/plano"
            element={
              <RequierePermiso permiso="logistica.view_planocarga">
                <PlanoPage />
              </RequierePermiso>
            }
          />
          <Route
            path="/pedidos"
            element={
              <RequierePermiso permiso="orders.view_pedido">
                <OrdersPage />
              </RequierePermiso>
            }
          />
          <Route
            path="/productos-pendientes"
            element={
              <RequierePermiso permiso="orders.view_pedido">
                <PendingProductsPage />
              </RequierePermiso>
            }
          />
          <Route
            path="/clientes"
            element={
              <RequierePermiso permiso="orders.view_cliente">
                <ClientsPage />
              </RequierePermiso>
            }
          />
          <Route
            path="/usuarios"
            element={
              <RequierePermiso permiso="accounts.view_usuario">
                <UsersPage />
              </RequierePermiso>
            }
          />
          {/* Configuración del negocio y de su tienda. Sin permiso propio:
              «Tu negocio» lo ve todo el equipo, y cada pestaña de contenido
              pide el suyo dentro de la página. */}
          <Route path="/contenido" element={<ConfiguracionPage />} />
          <Route
            path="/tienda"
            element={
              <RequierePermiso permiso="content.view_promobanner">
                <TiendaPage />
              </RequierePermiso>
            }
          />
          {/* «Tu negocio» ahora es una pestaña de Configuración. */}
          <Route path="/negocio" element={<Navigate to="/contenido?seccion=negocio/operacion" replace />} />
          <Route path="/perfil" element={<ProfilePage />} />
          <Route path="/configuracion" element={<SettingsPage />} />
          <Route path="/notificaciones" element={<NotificationsPage />} />
          <Route path="/ayuda" element={<HelpPage />} />
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </AuthProvider>
  );
}
