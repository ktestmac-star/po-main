import { BaseRepository } from './BaseRepository';
import { User } from '@/models/User';
import { User as IUser, UserRole } from '@/types';

export class UserRepository extends BaseRepository<User> {
  constructor() {
    super('users');
  }

  protected mapRowToEntity(row: any): User {
    return new User({
      id: row.id,
      username: row.username,
      mobile_number: row.mobile_number,
      role: row.role as UserRole,
      petrol_pump_id: row.petrol_pump_id,
      created_at: new Date(row.created_at),
      updated_at: new Date(row.updated_at),
      is_active: this.parseBoolean(row.is_active)
    });
  }

  protected mapEntityToRow(entity: User): any {
    return {
      id: entity.id,
      username: entity.username,
      mobile_number: entity.mobile_number,
      role: entity.role,
      petrol_pump_id: entity.petrol_pump_id,
      created_at: this.formatDate(entity.created_at),
      updated_at: this.formatDate(entity.updated_at),
      is_active: this.formatBoolean(entity.is_active)
    };
  }

  protected getColumnNames(): string[] {
    return [
      'id', 'username', 'mobile_number', 'role', 
      'petrol_pump_id', 'created_at', 'updated_at', 'is_active'
    ];
  }

  async findById(id: string): Promise<User | null> {
    return this.executeSelectSingleQuery(
      'SELECT * FROM users WHERE id = ?',
      [id]
    );
  }

  async findAll(): Promise<User[]> {
    return this.executeSelectQuery('SELECT * FROM users ORDER BY created_at DESC');
  }

  async findByUsername(username: string): Promise<User | null> {
    return this.executeSelectSingleQuery(
      'SELECT * FROM users WHERE username = ?',
      [username]
    );
  }

  async findByPumpId(pumpId: string): Promise<User[]> {
    return this.executeSelectQuery(
      'SELECT * FROM users WHERE petrol_pump_id = ? ORDER BY created_at DESC',
      [pumpId]
    );
  }

  async findByRole(role: UserRole): Promise<User[]> {
    return this.executeSelectQuery(
      'SELECT * FROM users WHERE role = ? ORDER BY created_at DESC',
      [role]
    );
  }

  async create(userData: IUser): Promise<User> {
    // Validate the user data
    this.validateEntity(userData, User.validate);

    // Generate ID if not provided
    const id = userData.id || this.generateId();
    
    const now = new Date();
    const userWithDefaults: IUser = {
      ...userData,
      id,
      created_at: userData.created_at || now,
      updated_at: userData.updated_at || now,
      is_active: userData.is_active !== undefined ? userData.is_active : true
    };

    const user = new User(userWithDefaults);
    await this.executeInsertQuery(user);
    
    return user;
  }

  async update(id: string, userData: Partial<IUser>): Promise<User> {
    const existingUser = await this.findById(id);
    if (!existingUser) {
      throw new Error(`User with ID ${id} not found`);
    }

    // Create updated user data
    const updatedData: IUser = {
      ...existingUser,
      ...userData,
      id, // Ensure ID doesn't change
      updated_at: new Date()
    };

    // Validate the updated data
    this.validateEntity(updatedData, User.validate);

    const updatedUser = new User(updatedData);
    await this.executeUpdateQuery(id, updatedUser);
    
    return updatedUser;
  }

  async delete(id: string): Promise<boolean> {
    return this.executeDeleteQuery(id);
  }

  async deactivateUser(id: string): Promise<User> {
    return this.update(id, { is_active: false });
  }

  async activateUser(id: string): Promise<User> {
    return this.update(id, { is_active: true });
  }

  async findActiveUsers(): Promise<User[]> {
    return this.executeSelectQuery(
      'SELECT * FROM users WHERE is_active = 1 ORDER BY created_at DESC'
    );
  }

  async findInactiveUsers(): Promise<User[]> {
    return this.executeSelectQuery(
      'SELECT * FROM users WHERE is_active = 0 ORDER BY created_at DESC'
    );
  }
}