# Super Admin Role System Documentation

## Overview

This document explains the new hierarchical role system with `super_admin` at the top, followed by `admin` with restricted permissions.

**Role Hierarchy:**
- `super_admin` (testbaror@gmail.com) - Full system access, can promote users to admin
- `admin` - Support access only, limited privileges, cannot promote to admin
- `provider`, `owner`, `tenant` - Standard users

---

## Setup Instructions

### 1. Database Migration

The migration file `supabase/migrations/20260327_add_super_admin_role.sql` must be executed to:
- Create the `promote_to_admin(uuid)` RPC function (SECURITY DEFINER)
- Initialize `testbaror@gmail.com` as super_admin
- Set up RLS policies to restrict admin promotion

**To apply the migration:**
```bash
npx supabase migration up
```

### 2. Initial Configuration

The user with email `testbaror@gmail.com` will be automatically set as `super_admin` upon first login (if not already set by the migration).

**Database fields to check:**
- `profiles.role_text = 'super_admin'` for super admin users
- `profiles.role = 'locataire'` (always) for admin/super_admin

---

## Functional Restrictions

### Super Admin Privileges

**Can:**
- View all users and their profiles
- Modify any user's role (promote/demote admin, provider, owner, tenant)
- Override BentoScore
- Access all moderation functions
- View complete audit logs
- Delete user accounts permanently
- See all sensitive information (KYC status, connection logs, etc.)
- NOT see "Support" button in sidebar (focuses on governance only)

**Routes:** `/admin/*`, `/admin/users`  
**Sidebar Label:** "Super Admin" (Violet/Gold badge)

### Admin Privileges

**Can:**
- View user list for support purposes
- Modify non-admin users' roles (provider, owner, tenant)
- View partial profile information
- Access BentoScore override (for non-admin users only)
- View moderation actions

**Cannot:**
- Promote users to admin (option hidden, request denied if attempted)
- Demote other admins
- Delete admin accounts
- View complete audit logs
- Access full KYC/security information
- See "Support" section in monitoring dashboard

**Routes:** `/admin/*` (limited views), `/admin/users` (restricted view)  
**Sidebar Label:** "Admin" (Rose/Red badge)

---

## User Interface Changes

### 1. Role Selection Dropdown

The role selection dropdown in user details now:
- **Super Admin:** Shows all options including "Administrateur"
- **Admin:** Shows only provider, owner, tenant (admin option hidden)

### 2. Sidebar Navigation

#### Super Admin Navigation
- Gouvernance (instead of Monitoring)
- Gestion utilisateurs
- Messages
- Logs Erreurs
- **"Support"** button: HIDDEN

#### Admin Navigation
- Monitoring
- Offres
- Messages
- Gestion utilisateurs (limited view)
- Logs Erreurs
- **"Support"** button: VISIBLE

### 3. Role Badges

New color scheme for role display:
- **Super Admin**: Gradient violet → amber (bg-gradient-to-r from-violet-100 to-amber-100)
- **Admin**: Rose (bg-rose-100)
- **Provider**: Amber (bg-amber-100)
- **Owner**: Emerald (bg-emerald-100)
- **Tenant**: Blue (bg-blue-100)

---

## Code Changes Summary

### Modified Files

1. **src/lib/auth.tsx**
   - Added `isSuperAdminEmail(email)` function to detect super_admin
   - Updated `buildFallbackProfile()` to recognize super_admin emails
   - Added super_admin detection in rawRole handling

2. **src/components/AppSidebar.tsx**
   - Added `super_admin` to `roleThemes` with gradient badge styling
   - Created `superAdminNavItems` array (without "Support")
   - Added `isSuperAdmin` detection
   - Hide "Support" button for super_admin users
   - Updated `roleKey` and `navItems` logic for super_admin

3. **src/components/AdminUserManagement.tsx**
   - Updated `UserProfile` type to include "super_admin"
   - Added `isSuperAdmin` and `isAdminLevel` detection
   - Added `getRoleBadgeStyle()` helper with super_admin styling
   - Restricted `updateUserRole()` to block admin promotion from non-super_admin
   - Hide "Administrateur" option from admin role dropdown
   - Display role badge in user list

4. **src/components/RoleGuard.tsx**
   - Added super_admin support in `getEffectiveRole()`
   - Super admin treated as "admin" for route-level access

5. **src/App.tsx**
   - Updated `getDefaultRouteForRole()` for super_admin routing
   - Updated `RoleRoute` component to recognize super_admin

### New Files

- **supabase/migrations/20260327_add_super_admin_role.sql**
  - RPC function: `promote_to_admin(uuid)` with SECURITY DEFINER
  - Initialize `testbaror@gmail.com` as super_admin
  - RLS policies for admin promotion restriction

---

## Promotion Flow

### How to Promote User to Admin

**Only super_admin can perform this action:**

1. Navigate to `/admin/users` (Gestion utilisateurs)
2. Find the user in the list
3. Click on the user to open their details
4. In the "Rôle" dropdown, select "Administrateur"
5. Confirm the change

**If non-super_admin admin tries:**
- Option is hidden from dropdown
- Error toast appears: "Accès réservé au Super Administrateur"

### Alternative: Direct RPC Call (Backend)

For backend operations, use the RPC function directly:

```sql
SELECT promote_to_admin('user-id-uuid');
```

This function:
- Checks if caller is super_admin (SECURITY DEFINER)
- Returns error if caller is not super_admin
- Updates `profiles.role_text = 'admin'` if authorized

---

## Security Considerations

1. **SECURITY DEFINER RPC**: The `promote_to_admin()` function runs with function owner's privileges, validating the caller is super_admin before allowing any changes.

2. **RLS Policies**: Database policies enforce role hierarchy at the database level.

3. **Frontend Validation**: UI-level restrictions provide UX clarity but should not be relied upon for security.

4. **Audit Trail**: Consider logging all admin promotions for compliance.

---

## Testing Checklist

- [ ] Super admin can see all menu options (no "Support" button)
- [ ] Super admin can promote users to admin
- [ ] Admin cannot see "Support" button in sidebar
- [ ] Admin cannot see "Administrateur" option in role dropdown
- [ ] Admin attempt to promote shows "Accès réservé au Super Administrateur" message
- [ ] Role badges display with correct colors
- [ ] Super admin badge shows gradient (Violet/Gold) styling
- [ ] Routes `/admin/*` accessible to both super_admin and admin (with restrictions)
- [ ] testbaror@gmail.com auto-configures as super_admin

---

## Future Enhancements

1. Add audit logging for all admin promotions
2. Implement time-based elevation (temporary admin promotion)
3. Add 2FA requirement for super_admin operations
4. Create admin activity dashboard
5. Add approval workflow for sensitive operations
