import { useState, useEffect } from 'react';
import { fetchOrders, updateOrderStatus, cancelOrder } from '../api';

function ConfirmModal({ order, onConfirm, onCancel }) {
  return (
    <div style={{
      position: 'fixed', inset: 0,
      background: 'rgba(0,0,0,0.45)',
      display: 'flex', alignItems: 'center', justifyContent: 'center',
      zIndex: 1000,
    }}>
      <div style={{
        background: '#fff', borderRadius: '8px',
        padding: '2rem', maxWidth: '400px', width: '90%',
        boxShadow: '0 4px 24px rgba(0,0,0,0.18)',
      }}>
        <h3 style={{ marginTop: 0 }}>Cancel Order #{order.id}?</h3>
        <p style={{ color: '#444' }}>
          <strong>{order.product_name}</strong> &times; {order.quantity}
        </p>
        <p style={{ color: '#666', fontSize: '0.9rem' }}>
          This will restore {order.quantity} unit(s) to inventory. This action cannot be undone.
        </p>
        <div style={{ display: 'flex', gap: '0.75rem', justifyContent: 'flex-end', marginTop: '1.5rem' }}>
          <button
            onClick={onCancel}
            style={{
              padding: '0.5rem 1.2rem', borderRadius: '4px',
              border: '1px solid #ccc', background: '#fff',
              cursor: 'pointer', fontSize: '0.9rem',
            }}
          >
            Keep Order
          </button>
          <button
            onClick={onConfirm}
            style={{
              padding: '0.5rem 1.2rem', borderRadius: '4px',
              border: 'none', background: '#e53e3e', color: '#fff',
              cursor: 'pointer', fontSize: '0.9rem',
            }}
          >
            Yes, Cancel Order
          </button>
        </div>
      </div>
    </div>
  );
}

function OrderList() {
  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [sortField, setSortField] = useState('created_at');
  const [sortDir, setSortDir] = useState('desc');
  const [actionError, setActionError] = useState(null);
  const [cancelTarget, setCancelTarget] = useState(null);

  const loadOrders = () => {
    setLoading(true);
    fetchOrders()
      .then(data => { setOrders(data); setError(null); })
      .catch(() => setError('Failed to load orders. Please try again.'))
      .finally(() => setLoading(false));
  };

  useEffect(() => { loadOrders(); }, []);

  const handleStatusChange = async (orderId, newStatus) => {
    const result = await updateOrderStatus(orderId, newStatus);
    if (result.error) {
      setActionError(`Status update failed: ${result.error}`);
    } else {
      loadOrders();
    }
  };

  const handleCancelConfirm = async () => {
    const order = cancelTarget;
    setCancelTarget(null);
    setActionError(null);
    const result = await cancelOrder(order.id);
    if (result.error) {
      setActionError(`Order #${order.id}: ${result.error}`);
    } else {
      loadOrders();
    }
  };

  const sortedOrders = [...orders].sort((a, b) => {
    let aVal = a[sortField];
    let bVal = b[sortField];
    if (sortField === 'total_amount') { aVal = parseFloat(aVal); bVal = parseFloat(bVal); }
    if (sortDir === 'asc') return aVal > bVal ? 1 : -1;
    return aVal < bVal ? 1 : -1;
  });

  const handleSort = (field) => {
    if (field === sortField) {
      setSortDir(sortDir === 'asc' ? 'desc' : 'asc');
    } else {
      setSortField(field);
      setSortDir('asc');
    }
  };

  const statusOptions = ['pending', 'confirmed', 'shipped', 'delivered'];

  if (loading) return <div className="order-list"><p>Loading orders...</p></div>;
  if (error) return <div className="order-list"><p style={{ color: 'red' }}>{error}</p></div>;

  return (
    <div className="order-list">
      {cancelTarget && (
        <ConfirmModal
          order={cancelTarget}
          onConfirm={handleCancelConfirm}
          onCancel={() => setCancelTarget(null)}
        />
      )}

      <h2>Orders ({orders.length})</h2>

      {actionError && (
        <div className="message error" style={{ marginBottom: '1rem' }}>{actionError}</div>
      )}

      <table className="order-table">
        <thead>
          <tr>
            <th onClick={() => handleSort('id')} style={{ cursor: 'pointer' }}>ID</th>
            <th>Customer</th>
            <th>Product</th>
            <th onClick={() => handleSort('quantity')} style={{ cursor: 'pointer' }}>Qty</th>
            <th onClick={() => handleSort('total_amount')} style={{ cursor: 'pointer' }}>Total</th>
            <th>Status</th>
            <th onClick={() => handleSort('created_at')} style={{ cursor: 'pointer' }}>Date</th>
            <th>Actions</th>
          </tr>
        </thead>
        <tbody>
          {sortedOrders.map((order) => (
            <tr key={order.id}>
              <td>#{order.id}</td>
              <td>
                <div>{order.customer_name}</div>
                <small style={{ color: '#999' }}>{order.customer_email}</small>
              </td>
              <td>{order.product_name}</td>
              <td>{order.quantity}</td>
              <td>₹{parseFloat(order.total_amount).toLocaleString()}</td>
              <td>
                {order.status === 'cancelled' ? (
                  <span style={{ color: '#999', fontStyle: 'italic' }}>cancelled</span>
                ) : (
                  <select
                    className="status-select"
                    value={order.status}
                    onChange={(e) => handleStatusChange(order.id, e.target.value)}
                  >
                    {statusOptions.map((s) => (
                      <option key={s} value={s}>{s}</option>
                    ))}
                  </select>
                )}
              </td>
              <td>{new Date(order.created_at).toLocaleDateString()}</td>
              <td>
                {['pending', 'confirmed'].includes(order.status) && (
                  <button
                    onClick={() => setCancelTarget(order)}
                    style={{
                      background: '#e53e3e', color: '#fff',
                      border: 'none', borderRadius: '4px',
                      padding: '0.25rem 0.6rem',
                      cursor: 'pointer', fontSize: '0.8rem',
                    }}
                  >
                    Cancel
                  </button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default OrderList;
