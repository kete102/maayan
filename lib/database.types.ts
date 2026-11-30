export type Json =
	| string
	| number
	| boolean
	| null
	| { [key: string]: Json | undefined }
	| Json[];

export type Database = {
	public: {
		Tables: {
			order_items: {
				Row: {
					created_at: string;
					id: string;
					order_id: string;
					product_id: string;
					product_name: string;
					quantity: number;
					unit_price_cents: number;
				};
				ComputedFields: never;
				Insert: {
					created_at?: string;
					id?: string;
					order_id: string;
					product_id: string;
					product_name: string;
					quantity: number;
					unit_price_cents: number;
				};
				Update: {
					created_at?: string;
					id?: string;
					order_id?: string;
					product_id?: string;
					product_name?: string;
					quantity?: number;
					unit_price_cents?: number;
				};
				Relationships: [
					{
						foreignKeyName: "order_items_order_id_fkey";
						columns: ["order_id"];
						isOneToOne: false;
						referencedRelation: "orders";
						referencedColumns: ["id"];
					},
					{
						foreignKeyName: "order_items_product_id_fkey";
						columns: ["product_id"];
						isOneToOne: false;
						referencedRelation: "products";
						referencedColumns: ["id"];
					},
				];
			};
			orders: {
				Row: {
					access_token_hash: string;
					confirmation_email_sent_at: string | null;
					created_at: string;
					currency: string;
					customer_email: string | null;
					discount_cents: number;
					discount_code: string | null;
					id: string;
					paid_at: string | null;
					shipping_address_line1: string | null;
					shipping_address_line2: string | null;
					shipping_cents: number;
					shipping_city: string | null;
					shipping_country_code: string | null;
					shipping_name: string | null;
					shipping_phone: string | null;
					shipping_postal_code: string | null;
					shipping_region: string | null;
					status: string;
					stripe_checkout_session_id: string | null;
					stripe_payment_intent_id: string | null;
					subtotal_cents: number;
					total_cents: number;
					updated_at: string;
				};
				ComputedFields: never;
				Insert: {
					access_token_hash: string;
					confirmation_email_sent_at?: string | null;
					created_at?: string;
					currency?: string;
					customer_email?: string | null;
					discount_cents?: number;
					discount_code?: string | null;
					id?: string;
					paid_at?: string | null;
					shipping_address_line1?: string | null;
					shipping_address_line2?: string | null;
					shipping_cents?: number;
					shipping_city?: string | null;
					shipping_country_code?: string | null;
					shipping_name?: string | null;
					shipping_phone?: string | null;
					shipping_postal_code?: string | null;
					shipping_region?: string | null;
					status?: string;
					stripe_checkout_session_id?: string | null;
					stripe_payment_intent_id?: string | null;
					subtotal_cents: number;
					total_cents: number;
					updated_at?: string;
				};
				Update: {
					access_token_hash?: string;
					confirmation_email_sent_at?: string | null;
					created_at?: string;
					currency?: string;
					customer_email?: string | null;
					discount_cents?: number;
					discount_code?: string | null;
					id?: string;
					paid_at?: string | null;
					shipping_address_line1?: string | null;
					shipping_address_line2?: string | null;
					shipping_cents?: number;
					shipping_city?: string | null;
					shipping_country_code?: string | null;
					shipping_name?: string | null;
					shipping_phone?: string | null;
					shipping_postal_code?: string | null;
					shipping_region?: string | null;
					status?: string;
					stripe_checkout_session_id?: string | null;
					stripe_payment_intent_id?: string | null;
					subtotal_cents?: number;
					total_cents?: number;
					updated_at?: string;
				};
				Relationships: [];
			};
			products: {
				Row: {
					active: boolean;
					contents: string[];
					created_at: string;
					description: string;
					features: string[];
					id: string;
					image_paths: string[];
					name: string;
					price_cents: number;
					short_description: string;
					slug: string;
					specs: NonNullable<Json>;
					stock: number;
					updated_at: string;
				};
				ComputedFields: never;
				Insert: {
					active?: boolean;
					contents?: string[];
					created_at?: string;
					description: string;
					features?: string[];
					id?: string;
					image_paths?: string[];
					name: string;
					price_cents: number;
					short_description: string;
					slug: string;
					specs?: NonNullable<Json>;
					stock?: number;
					updated_at?: string;
				};
				Update: {
					active?: boolean;
					contents?: string[];
					created_at?: string;
					description?: string;
					features?: string[];
					id?: string;
					image_paths?: string[];
					name?: string;
					price_cents?: number;
					short_description?: string;
					slug?: string;
					specs?: NonNullable<Json>;
					stock?: number;
					updated_at?: string;
				};
				Relationships: [];
			};
			stock_reservations: {
				Row: {
					created_at: string;
					expires_at: string;
					id: string;
					order_id: string;
					product_id: string;
					quantity: number;
					status: string;
				};
				ComputedFields: never;
				Insert: {
					created_at?: string;
					expires_at: string;
					id?: string;
					order_id: string;
					product_id: string;
					quantity: number;
					status?: string;
				};
				Update: {
					created_at?: string;
					expires_at?: string;
					id?: string;
					order_id?: string;
					product_id?: string;
					quantity?: number;
					status?: string;
				};
				Relationships: [
					{
						foreignKeyName: "stock_reservations_order_id_fkey";
						columns: ["order_id"];
						isOneToOne: false;
						referencedRelation: "orders";
						referencedColumns: ["id"];
					},
					{
						foreignKeyName: "stock_reservations_product_id_fkey";
						columns: ["product_id"];
						isOneToOne: false;
						referencedRelation: "products";
						referencedColumns: ["id"];
					},
				];
			};
			stripe_events: {
				Row: {
					attempts: number;
					id: string;
					processed_at: string | null;
					processing_error: string | null;
					received_at: string;
					type: string;
				};
				ComputedFields: never;
				Insert: {
					attempts?: number;
					id: string;
					processed_at?: string | null;
					processing_error?: string | null;
					received_at?: string;
					type: string;
				};
				Update: {
					attempts?: number;
					id?: string;
					processed_at?: string | null;
					processing_error?: string | null;
					received_at?: string;
					type?: string;
				};
				Relationships: [];
			};
			waitlist: {
				Row: {
					commercial_communications_accepted_at: string | null;
					confirmation_email_attempts: number;
					confirmation_email_claim_token: string | null;
					confirmation_email_locked_until: string | null;
					confirmation_email_next_retry_at: string;
					confirmation_email_sent_at: string | null;
					confirmation_email_status: string;
					discount_code: string | null;
					discount_code_expires_at: string | null;
					discount_code_reserved_order_id: string | null;
					discount_code_reserved_until: string | null;
					discount_code_used_at: string | null;
					discount_code_used_order_id: string | null;
					id: number;
					privacy_accepted_at: string;
					user_email: string;
					user_last_name: string;
					user_name: string;
				};
				ComputedFields: never;
				Insert: {
					commercial_communications_accepted_at?: string | null;
					confirmation_email_attempts?: number;
					confirmation_email_claim_token?: string | null;
					confirmation_email_locked_until?: string | null;
					confirmation_email_next_retry_at?: string;
					confirmation_email_sent_at?: string | null;
					confirmation_email_status?: string;
					discount_code?: string | null;
					discount_code_expires_at?: string | null;
					discount_code_reserved_order_id?: string | null;
					discount_code_reserved_until?: string | null;
					discount_code_used_at?: string | null;
					discount_code_used_order_id?: string | null;
					id?: number;
					privacy_accepted_at: string;
					user_email: string;
					user_last_name: string;
					user_name: string;
				};
				Update: {
					commercial_communications_accepted_at?: string | null;
					confirmation_email_attempts?: number;
					confirmation_email_claim_token?: string | null;
					confirmation_email_locked_until?: string | null;
					confirmation_email_next_retry_at?: string;
					confirmation_email_sent_at?: string | null;
					confirmation_email_status?: string;
					discount_code?: string | null;
					discount_code_expires_at?: string | null;
					discount_code_reserved_order_id?: string | null;
					discount_code_reserved_until?: string | null;
					discount_code_used_at?: string | null;
					discount_code_used_order_id?: string | null;
					id?: number;
					privacy_accepted_at?: string;
					user_email?: string;
					user_last_name?: string;
					user_name?: string;
				};
				Relationships: [
					{
						foreignKeyName: "waitlist_discount_reserved_order_fkey";
						columns: ["discount_code_reserved_order_id"];
						isOneToOne: false;
						referencedRelation: "orders";
						referencedColumns: ["id"];
					},
					{
						foreignKeyName: "waitlist_discount_used_order_fkey";
						columns: ["discount_code_used_order_id"];
						isOneToOne: false;
						referencedRelation: "orders";
						referencedColumns: ["id"];
					},
				];
			};
		};
		Views: {
			[_ in never]: never;
		};
		Functions: {
			claim_waitlist_email: { Args: { p_email?: string }; Returns: Json };
			consume_reservation: { Args: { p_order_id: string }; Returns: string };
			create_checkout_order: {
				Args: {
					p_access_token_hash: string;
					p_discount_code?: string;
					p_product_id: string;
					p_quantity: number;
					p_shipping_cents: number;
				};
				Returns: Json;
			};
			finish_waitlist_email: {
				Args: { p_email: string; p_success: boolean; p_token: string };
				Returns: boolean;
			};
			register_waitlist: {
				Args: {
					p_commercial_communications_accepted: boolean;
					p_email: string;
					p_last_name: string;
					p_name: string;
				};
				Returns: Json;
			};
			release_reservation: { Args: { p_order_id: string }; Returns: string };
			reserve_discount_code: {
				Args: { p_code: string; p_order_id: string; p_ttl?: string };
				Returns: number;
			};
			reserve_stock: {
				Args: {
					p_order_id: string;
					p_product_id: string;
					p_quantity: number;
					p_ttl?: string;
				};
				Returns: string;
			};
		};
		Enums: {
			[_ in never]: never;
		};
		CompositeTypes: {
			[_ in never]: never;
		};
	};
};

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">;

type DefaultSchema = DatabaseWithoutInternals[Extract<
	keyof Database,
	"public"
>];

export type Tables<
	DefaultSchemaTableNameOrOptions extends
		| keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
		| { schema: keyof DatabaseWithoutInternals },
	TableName extends (DefaultSchemaTableNameOrOptions extends {
		schema: keyof DatabaseWithoutInternals;
	}
		? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
				DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
		: never) = never,
> = DefaultSchemaTableNameOrOptions extends {
	schema: keyof DatabaseWithoutInternals;
}
	? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
			DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
			Row: infer R;
		}
		? R
		: never
	: DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
				DefaultSchema["Views"])
		? (DefaultSchema["Tables"] &
				DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
				Row: infer R;
			}
			? R
			: never
		: never;

export type TablesInsert<
	DefaultSchemaTableNameOrOptions extends
		keyof DefaultSchema["Tables"] | { schema: keyof DatabaseWithoutInternals },
	TableName extends (DefaultSchemaTableNameOrOptions extends {
		schema: keyof DatabaseWithoutInternals;
	}
		? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
		: never) = never,
> = DefaultSchemaTableNameOrOptions extends {
	schema: keyof DatabaseWithoutInternals;
}
	? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
			Insert: infer I;
		}
		? I
		: never
	: DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
		? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
				Insert: infer I;
			}
			? I
			: never
		: never;

export type TablesUpdate<
	DefaultSchemaTableNameOrOptions extends
		keyof DefaultSchema["Tables"] | { schema: keyof DatabaseWithoutInternals },
	TableName extends (DefaultSchemaTableNameOrOptions extends {
		schema: keyof DatabaseWithoutInternals;
	}
		? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
		: never) = never,
> = DefaultSchemaTableNameOrOptions extends {
	schema: keyof DatabaseWithoutInternals;
}
	? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
			Update: infer U;
		}
		? U
		: never
	: DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
		? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
				Update: infer U;
			}
			? U
			: never
		: never;

export type Enums<
	DefaultSchemaEnumNameOrOptions extends
		keyof DefaultSchema["Enums"] | { schema: keyof DatabaseWithoutInternals },
	EnumName extends (DefaultSchemaEnumNameOrOptions extends {
		schema: keyof DatabaseWithoutInternals;
	}
		? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
		: never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
	schema: keyof DatabaseWithoutInternals;
}
	? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
	: DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
		? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
		: never;

export type CompositeTypes<
	PublicCompositeTypeNameOrOptions extends
		| keyof DefaultSchema["CompositeTypes"]
		| { schema: keyof DatabaseWithoutInternals },
	CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
		schema: keyof DatabaseWithoutInternals;
	}
		? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
		: never) = never,
> = PublicCompositeTypeNameOrOptions extends {
	schema: keyof DatabaseWithoutInternals;
}
	? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
	: PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
		? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
		: never;

export const Constants = {
	public: {
		Enums: {},
	},
} as const;
