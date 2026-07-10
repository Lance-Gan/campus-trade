package com.campus.trade.service;

import com.campus.trade.dto.AddressRequest;
import com.campus.trade.dto.AddressResponse;
import com.campus.trade.entity.Address;
import com.campus.trade.entity.SysUser;
import com.campus.trade.enums.Role;
import com.campus.trade.repository.AddressRepository;
import com.campus.trade.repository.SysUserRepository;
import com.campus.trade.security.CurrentUser;
import lombok.RequiredArgsConstructor;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;

@Service
@RequiredArgsConstructor
public class AddressService {

    private final AddressRepository addressRepository;
    private final SysUserRepository sysUserRepository;

    public List<AddressResponse> listMyAddresses() {
        CurrentUser currentUser = getCurrentUser();

        if (currentUser.role() != Role.USER) {
            throw new IllegalArgumentException("Only users can view their addresses.");
        }

        return addressRepository.findByUserIdOrderByDefaultFlagDescUpdatedAtDescIdDesc(currentUser.id())
                .stream()
                .map(this::toResponse)
                .toList();
    }

    public List<AddressResponse> listAllAddressesForAdmin() {
        return addressRepository.findAllByOrderByUpdatedAtDescIdDesc()
                .stream()
                .map(this::toResponse)
                .toList();
    }

    @Transactional
    public AddressResponse createAddress(AddressRequest request) {
        CurrentUser currentUser = getCurrentUser();

        if (currentUser.role() != Role.USER) {
            throw new IllegalArgumentException("Only users can create addresses.");
        }

        boolean shouldBeDefault = Boolean.TRUE.equals(request.defaultFlag())
                || addressRepository.countByUserId(currentUser.id()) == 0;

        if (shouldBeDefault) {
            clearDefaultAddress(currentUser.id());
        }

        Address address = new Address();
        address.setUserId(currentUser.id());
        fillAddress(address, request);
        address.setDefaultFlag(shouldBeDefault);

        Address savedAddress = addressRepository.save(address);
        return toResponse(savedAddress);
    }

    @Transactional
    public AddressResponse updateAddress(Long id, AddressRequest request) {
        CurrentUser currentUser = getCurrentUser();

        if (currentUser.role() != Role.USER) {
            throw new IllegalArgumentException("Only users can update addresses.");
        }

        Address address = findAddressOrThrow(id);
        ensureOwner(address, currentUser);

        boolean shouldBeDefault = Boolean.TRUE.equals(request.defaultFlag());

        if (shouldBeDefault) {
            clearDefaultAddress(currentUser.id());
        }

        fillAddress(address, request);
        address.setDefaultFlag(shouldBeDefault);

        Address savedAddress = addressRepository.save(address);
        return toResponse(savedAddress);
    }

    @Transactional
    public void deleteAddress(Long id) {
        CurrentUser currentUser = getCurrentUser();

        if (currentUser.role() != Role.USER) {
            throw new IllegalArgumentException("Only users can delete addresses.");
        }

        Address address = findAddressOrThrow(id);
        ensureOwner(address, currentUser);

        boolean wasDefault = Boolean.TRUE.equals(address.getDefaultFlag());

        addressRepository.delete(address);

        if (wasDefault) {
            List<Address> remainingAddresses =
                    addressRepository.findByUserIdOrderByDefaultFlagDescUpdatedAtDescIdDesc(currentUser.id());

            if (!remainingAddresses.isEmpty()) {
                Address nextDefaultAddress = remainingAddresses.get(0);
                nextDefaultAddress.setDefaultFlag(true);
                addressRepository.save(nextDefaultAddress);
            }
        }
    }

    @Transactional
    public AddressResponse setDefaultAddress(Long id) {
        CurrentUser currentUser = getCurrentUser();

        if (currentUser.role() != Role.USER) {
            throw new IllegalArgumentException("Only users can set default address.");
        }

        Address address = findAddressOrThrow(id);
        ensureOwner(address, currentUser);

        clearDefaultAddress(currentUser.id());
        address.setDefaultFlag(true);

        Address savedAddress = addressRepository.save(address);
        return toResponse(savedAddress);
    }

    private void clearDefaultAddress(Long userId) {
        List<Address> defaultAddresses = addressRepository.findByUserIdAndDefaultFlagTrue(userId);

        for (Address address : defaultAddresses) {
            address.setDefaultFlag(false);
        }

        addressRepository.saveAll(defaultAddresses);
    }

    private void fillAddress(Address address, AddressRequest request) {
        address.setFullName(request.fullName().trim());
        address.setPhone(request.phone().trim());
        address.setAddressLine1(request.addressLine1().trim());
        address.setAddressLine2(request.addressLine2() == null ? "" : request.addressLine2().trim());
        address.setSuburb(request.suburb().trim());
        address.setState(request.state().trim().toUpperCase());
        address.setPostcode(request.postcode().trim());
        address.setCountry(request.country().trim());
    }

    private Address findAddressOrThrow(Long id) {
        return addressRepository.findById(id)
                .orElseThrow(() -> new IllegalArgumentException("Address not found."));
    }

    private void ensureOwner(Address address, CurrentUser currentUser) {
        if (!address.getUserId().equals(currentUser.id())) {
            throw new IllegalArgumentException("You can only manage your own addresses.");
        }
    }

    private AddressResponse toResponse(Address address) {
        String username = sysUserRepository.findById(address.getUserId())
                .map(SysUser::getUsername)
                .orElse("-");

        return new AddressResponse(
                address.getId(),
                address.getUserId(),
                username,
                address.getFullName(),
                address.getPhone(),
                address.getAddressLine1(),
                address.getAddressLine2(),
                address.getSuburb(),
                address.getState(),
                address.getPostcode(),
                address.getCountry(),
                address.getDefaultFlag(),
                address.getCreatedAt(),
                address.getUpdatedAt()
        );
    }

    private CurrentUser getCurrentUser() {
        Object principal = SecurityContextHolder
                .getContext()
                .getAuthentication()
                .getPrincipal();

        if (!(principal instanceof CurrentUser currentUser)) {
            throw new IllegalStateException("Current user is not authenticated.");
        }

        return currentUser;
    }
}
