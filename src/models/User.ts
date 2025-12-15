import { User as IUser, UserRole, ValidationResult } from '@/types';

export class User implements IUser {
  id: string;
  username: string;
  mobile_number: string;
  role: UserRole;
  petrol_pump_id: string;
  created_at: Date;
  updated_at: Date;
  is_active: boolean;

  constructor(data: IUser) {
    this.id = data.id;
    this.username = data.username;
    this.mobile_number = data.mobile_number;
    this.role = data.role;
    this.petrol_pump_id = data.petrol_pump_id;
    this.created_at = data.created_at;
    this.updated_at = data.updated_at;
    this.is_active = data.is_active;
  }

  static validate(data: Partial<IUser>): ValidationResult {
    const errors: string[] = [];

    if (!data.username || data.username.trim().length === 0) {
      errors.push('Username is required');
    }

    if (!data.mobile_number || !/^\d{10}$/.test(data.mobile_number)) {
      errors.push('Valid 10-digit mobile number is required');
    }

    if (!data.role || !Object.values(UserRole).includes(data.role)) {
      errors.push('Valid user role is required');
    }

    if (!data.petrol_pump_id || data.petrol_pump_id.trim().length === 0) {
      errors.push('Petrol pump ID is required');
    }

    return {
      isValid: errors.length === 0,
      errors
    };
  }

  hasRole(role: UserRole): boolean {
    return this.role === role;
  }

  canAccessPump(pumpId: string): boolean {
    return this.petrol_pump_id === pumpId;
  }

  isOwner(): boolean {
    return this.role === UserRole.OWNER;
  }

  isManager(): boolean {
    return this.role === UserRole.MANAGER;
  }

  isOperator(): boolean {
    return this.role === UserRole.OPERATOR;
  }
}