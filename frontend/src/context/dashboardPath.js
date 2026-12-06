export function dashboardPath(user) {
    if (user?.role === 'department_staff') return '/assignments';
    return user?.role === 'admin' ? '/admin' : '/citizen';
}
