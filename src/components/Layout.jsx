import { NavLink, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard,
  FileUp,
  BarChart3,
  Briefcase,
  UserCheck,
  Sparkles,
  Target,
  ClipboardList,
  LogOut,
} from 'lucide-react';
import careerPathLogo from '../assets/careerpath-logo.png';

const navItems = [
  { to: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { to: '/resume', label: 'Resume Upload', icon: FileUp },
  { to: '/analysis', label: 'Resume Analysis', icon: BarChart3 },
  { to: '/jobs', label: 'Job Discovery', icon: Briefcase },
  { to: '/improve', label: 'Fix My Resume', icon: Sparkles },
  { to: '/learning', label: 'Skill Gaps & Plan', icon: Target },
  { to: '/applications', label: 'Applications', icon: ClipboardList },
  { to: '/profile', label: 'Profile & GitHub', icon: UserCheck },
];

export default function Layout({ user, onLogout, children }) {
  const navigate = useNavigate();

  const handleLogout = () => {
    onLogout();
    navigate('/login');
  };

  return (
    <div style={{ display: 'flex', width: '100%', height: '100vh', overflow: 'hidden' }}>
      <aside
        style={{
          width: '256px',
          height: '100%',
          overflowY: 'auto',
          background: 'rgba(12, 18, 31, 0.96)',
          borderRight: '1px solid rgba(129, 140, 248, 0.26)',
          padding: '22px 14px',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          flexShrink: 0,
        }}
      >
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', padding: '0 10px 18px', borderBottom: '1px solid rgba(148, 163, 184, 0.12)', marginBottom: '16px' }}>
            <img
              src={careerPathLogo}
              alt="CareerPath AI logo"
              style={{ width: '36px', height: '36px', borderRadius: '9px', objectFit: 'cover', boxShadow: '0 0 16px rgba(103, 232, 249, 0.35)' }}
            />
            <span style={{ fontSize: '18px', fontWeight: '700', background: 'linear-gradient(90deg, #f8fafc, #67e8f9)', WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent' }}>
              CareerPath AI
            </span>
          </div>

          <nav style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
            {navItems.map(({ to, label, icon: Icon }) => (
              <NavLink
                key={to}
                to={to}
                style={({ isActive }) => ({
                  display: 'flex',
                  alignItems: 'center',
                  gap: '10px',
                  padding: '10px 12px',
                  borderRadius: '10px',
                  textDecoration: 'none',
                  fontSize: '14px',
                  fontWeight: isActive ? '600' : '400',
                  background: isActive ? 'linear-gradient(90deg, rgba(99, 102, 241, 0.28), rgba(34, 211, 238, 0.16))' : 'transparent',
                  border: isActive ? '1px solid rgba(34, 211, 238, 0.35)' : '1px solid transparent',
                  color: isActive ? '#67e8f9' : '#b0bdcf',
                })}
              >
                <Icon size={18} />
                <span>{label}</span>
              </NavLink>
            ))}
          </nav>
        </div>

        <div style={{ borderTop: '1px solid rgba(148, 163, 184, 0.12)', paddingTop: '14px' }}>
          <div style={{ fontSize: '12px', color: '#a8b5c7', padding: '0 10px 10px' }}>
            {user?.email || 'Google Account'}
          </div>
          <button
            type="button"
            onClick={handleLogout}
            style={{
              width: '100%',
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              padding: '10px 12px',
              background: 'rgba(239, 68, 68, 0.12)',
              color: '#fca5a5',
              border: '1px solid rgba(239, 68, 68, 0.25)',
              borderRadius: '10px',
              fontSize: '14px',
              fontWeight: '600',
              cursor: 'pointer',
            }}
          >
            <LogOut size={16} /> Logout
          </button>
        </div>
      </aside>

      <main
        style={{
          flex: 1,
          minWidth: 0,
          minHeight: 0,
          padding: '30px 34px',
          overflowY: 'auto',
          overflowX: 'hidden',
        }}
      >
        {children}
      </main>
    </div>
  );
}